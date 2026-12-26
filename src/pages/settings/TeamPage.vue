<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { Crown, History, Plus, Search, ShieldCheck, UserPlus, Users, RefreshCw, LockKeyhole } from '@lucide/vue'
import { api, ApiError } from '@/services/api'
import { type Member, type Overview, type Action, events } from '@/services/team'
import { useSessionStore } from '@/stores/session'
import { formatDateTime } from '@/utils/format'
import PageHeader from '@/components/layout/PageHeader.vue'
import Card from '@/components/ui/Card.vue'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import Drawer from '@/components/ui/Drawer.vue'
import Dialog from '@/components/ui/Dialog.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import Checkbox from '@/components/ui/Checkbox.vue'
import FormField from '@/components/ui/FormField.vue'
import Select from '@/components/ui/Select.vue'
import Skeleton from '@/components/ui/Skeleton.vue'
import TeamRoles from './TeamRoles.vue'

const route = useRoute(),
  router = useRouter(),
  session = useSessionStore()
const rolePage = computed(() => route.path.endsWith('/roles'))
const data = ref<Overview>(),
  team = computed(() => (data.value?.owner ? data.value : null))
const loading = ref(false),
  busy = ref(false),
  error = ref(''),
  search = ref('')
const invite = ref(false),
  assign = ref(false),
  confirm = ref(false),
  history = ref(false),
  create = ref(false)
const code = ref(''),
  email = ref(''),
  roleId = ref(''),
  selected = ref<string[]>([]),
  target = ref<Member>()
const roleOptions = computed(
  () => team.value?.roles.filter((r) => r.assignable).map((r) => ({ label: r.name, value: r.id })) ?? [],
)
const roleName = (id: string) => team.value?.roles.find((r) => r.id === id)?.name ?? '角色已停用'
const people = computed(
  () =>
    team.value?.members
      .filter((m) =>
        [m.name, m.hint, m.id, ...m.roles.map(roleName)].join(' ').toLowerCase().includes(search.value.trim().toLowerCase()),
      )
      .sort((a, b) => Number(b.owner) - Number(a.owner)) ?? [],
)
let generation = 0
async function refresh() {
  const id = ++generation
  loading.value = true
  error.value = ''
  data.value = undefined
  try {
    const result = await api.account.team()
    if (id === generation) data.value = result
  } catch (e) {
    if (id === generation) error.value = e instanceof Error ? e.message : '加载团队失败'
  } finally {
    if (id === generation) loading.value = false
  }
}
function close() {
  invite.value = assign.value = confirm.value = create.value = history.value = false
  target.value = undefined
  code.value = email.value = roleId.value = ''
}
watch(
  () => route.path,
  () => {
    close()
    search.value = ''
    void refresh()
  },
  { immediate: true },
)
async function save(action: Action, body: unknown) {
  if (busy.value) return
  busy.value = true
  try {
    const response = await api.account.teamWrite(action, body)
    close()
    if (action === 'owner' && response.outcome === 'APPLIED') {
      await session.logout()
      await router.replace('/login')
      toast.success('已成为商户所有者，请重新登录')
      return
    }
    toast.success(action === 'invite' ? '邀请已发出，链接 10 分钟内有效' : '操作成功')
    await refresh()
  } catch (e) {
    const unknown = e instanceof ApiError && (e.httpStatus === 0 || Number(e.httpStatus) >= 500)
    toast.error(e instanceof Error ? e.message : '操作未完成', {
      description: unknown ? '请先刷新核对结果，避免重复提交。' : undefined,
    })
    if (unknown || (e instanceof ApiError && e.httpStatus === 409)) {
      close()
      await refresh()
    }
  } finally {
    busy.value = false
  }
}
function openInvite() {
  email.value = roleId.value = ''
  invite.value = true
}
function editMember(m: Member, changeRoles: boolean) {
  target.value = m
  selected.value = [...m.roles]
  if (changeRoles) assign.value = true
  else confirm.value = true
}
function sendInvite() {
  const role = team.value?.roles.find((r) => r.id === roleId.value)
  if (role) void save('invite', { email: email.value.trim(), roleId: role.id, version: role.version })
}
function updateRoles() {
  if (target.value)
    void save('assign', {
      memberId: target.value.id,
      version: target.value.version,
      roles: team.value?.roles
        .filter((r) => selected.value.includes(r.id))
        .map((r) => ({ id: r.id, version: r.version })),
    })
}
function toggle() {
  if (target.value)
    void save('status', {
      memberId: target.value.id,
      version: target.value.version,
      status: target.value.status === 'active' ? 'disabled' : 'active',
    })
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <PageHeader
      :title="rolePage ? '角色管理' : '成员管理'"
      :description="
        rolePage ? '按工作职责分配权限，限定可访问的应用。' : '邀请同事加入商户，管理他们的角色和登录权限。'
      "
    >
      <template v-if="team" #actions>
        <Button @click="history = true"><History />操作记录</Button>
        <Button v-if="rolePage" variant="primary" @click="create = true"><Plus />新建角色</Button>
        <Button
          v-else
          variant="primary"
          @click="openInvite"
          ><UserPlus />邀请成员</Button
        >
      </template>
    </PageHeader>
    <Card v-if="loading"><Skeleton v-for="i in 3" :key="i" class="my-3 h-12" /></Card>
    <Card v-else-if="error"
      ><p role="alert" class="mb-4 text-sm">{{ error }}</p>
      <Button @click="refresh"><RefreshCw />重新加载</Button></Card
    >
    <Card v-else-if="data && !data.owner" class="max-w-2xl">
      <div class="flex items-start gap-4">
        <div class="rounded-xl bg-accent p-3 text-primary"><ShieldCheck class="size-6" /></div>
        <div class="min-w-0 flex-1">
          <h2 class="font-semibold">{{ data.canAccept ? '确认商户所有者身份' : '需要商户所有者权限' }}</h2>
          <p v-if="!data.canAccept" class="mt-2 text-sm text-muted-foreground">
            请联系当前商户的所有者管理成员和角色。
          </p>
          <form v-else class="mt-2 space-y-4" @submit.prevent="save('owner', { code: code.trim() })">
            <p class="text-sm leading-6 text-muted-foreground">
              当前商户尚未指定所有者。请联系平台运维发起邀请，再输入原登录邮箱收到的确认码。确认后，你将拥有全部应用、门店、退款、密钥及成员管理权限，此账号在该商户的所有设备需重新登录。
            </p>
            <div class="rounded-md bg-muted px-3 py-2 text-[13px] break-all">
              {{ session.merchant?.name || '当前商户' }} · {{ session.user?.email }}
            </div>
            <FormField label="邮箱确认码" for="owner-code" hint="10 分钟内有效，仅限本人使用。">
              <Input
                id="owner-code"
                v-model="code"
                type="password"
                autocomplete="one-time-code"
                placeholder="粘贴邮件中的 32 位确认码"
              />
            </FormField>
            <Button variant="primary" type="submit" :loading="busy" :disabled="!/^[a-f0-9]{32}$/.test(code.trim())"
              >接受邀请并重新登录</Button
            >
          </form>
        </div>
      </div>
    </Card>
    <template v-if="team">
      <TeamRoles v-if="rolePage" v-model:create="create" :team="team" :busy="busy" @save="save('role', $event)" />
      <Card v-else :padded="false">
        <template #header
          ><div class="flex items-center gap-2 self-center">
            <Users class="size-4 text-muted-foreground" />
            <h2 class="text-sm font-semibold">商户成员</h2>
            <span class="rounded-md bg-muted px-2 text-xs tabular">{{ team.members.length }}</span>
          </div></template
        >
        <template #actions
          ><Input v-model="search" class="max-w-64" aria-label="搜索成员或角色" placeholder="搜索成员或角色"
            ><template #prefix><Search /></template></Input
        ></template>
        <div class="sm:overflow-x-auto">
          <table class="block w-full text-left text-[13px] sm:table sm:min-w-[610px]">
            <thead class="hidden bg-muted/50 text-xs sm:table-header-group text-muted-foreground">
              <tr>
                <th class="px-5 py-3 font-medium">成员</th>
                <th class="p-3 font-medium">角色</th>
                <th class="p-3 font-medium">状态</th>
                <th class="px-5 py-3 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody class="block divide-y divide-border sm:table-row-group">
              <tr
                v-for="m in people"
                :key="m.id"
                class="grid grid-cols-[1fr_auto] items-center gap-2 px-5 py-4 hover:bg-muted/30 sm:table-row"
              >
                <td class="min-w-0 sm:px-5 sm:py-4">
                  <div class="flex items-center gap-2.5 font-medium">
                    <span class="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-primary">{{
                      Array.from(m.name)[0]
                    }}</span
                    ><span class="break-all">{{ m.name }}
                      <span class="block text-xs font-normal text-muted-foreground">{{ m.hint }} · #{{ m.id.slice(-6) }}</span>
                    </span
                    ><Crown v-if="m.owner" class="size-4 text-amber-500" aria-label="所有者" />
                  </div>
                </td>
                <td class="col-span-2 sm:p-3">
                  <div class="flex flex-wrap gap-1">
                    <span v-for="role in m.roles" :key="role" class="rounded-md bg-muted px-2 py-1 text-xs">{{
                      roleName(role)
                    }}</span>
                  </div>
                </td>
                <td class="col-start-2 row-start-1 sm:p-3">
                  <span class="inline-flex items-center gap-1.5"
                    ><span
                      :class="m.status === 'active' ? 'bg-emerald-500' : 'bg-muted-foreground'"
                      class="size-1.5 rounded-full"
                    />{{ m.status === 'active' ? '已启用' : '已停用' }}</span
                  >
                </td>
                <td class="col-span-2 sm:px-5 sm:py-3">
                  <div class="flex items-center justify-end gap-4">
                    <span v-if="m.owner" class="flex items-center gap-1.5 text-xs text-muted-foreground"
                      ><LockKeyhole class="size-3.5" />当前账号</span
                    >
                    <template v-else>
                      <Button
                        v-if="m.status === 'active'"
                        variant="link"
                        size="sm"
                        @click="editMember(m, true)"
                        >分配角色</Button
                      >
                      <Button
                        variant="link"
                        size="sm"
                        :class="m.status === 'active' ? 'text-danger' : ''"
                        @click="editMember(m, false)"
                        >{{ m.status === 'active' ? '停用' : '启用' }}</Button
                      >
                    </template>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="!people.length" class="p-10 text-center text-sm text-muted-foreground">没有匹配的成员</p>
      </Card>
      <Dialog
        v-model:open="invite"
        title="邀请成员"
        description="邀请将发送至该邮箱。新成员在接受时自行设置密码。"
        :dismissible="!busy"
      >
        <form id="invite" class="space-y-4" @submit.prevent="sendInvite">
          <FormField label="工作邮箱" for="email"
            ><Input id="email" v-model="email" required type="email" placeholder="name@example.com"
          /></FormField>
          <FormField label="初始角色" for="invite-role"
            ><Select id="invite-role" v-model="roleId" :options="roleOptions"
          /></FormField>
        </form>
        <template #footer
          ><Button @click="invite = false">取消</Button
          ><Button type="submit" form="invite" variant="primary" :disabled="!roleId || !email" :loading="busy"
            >发送邀请</Button
          ></template
        >
      </Dialog>
      <Dialog
        v-model:open="assign"
        title="分配角色"
        :description="'为 ' + target?.name + '（#' + target?.id.slice(-6) + '）选择一个或多个角色，权限将合并生效。'"
      >
        <label v-for="r in roleOptions" :key="r.value" class="flex cursor-pointer items-center gap-3 py-2 text-sm">
          <Checkbox
            :model-value="selected.includes(r.value)"
            @update:model-value="
              (v) => (selected = v ? [...selected, r.value] : selected.filter((id) => id !== r.value))
            "
          />{{ r.label }}
        </label>
        <template #footer
          ><Button @click="assign = false">取消</Button
          ><Button
            variant="primary"
            :loading="busy"
            :disabled="!selected.length || selected.some((id) => !roleOptions.some((r) => r.value === id))"
            @click="updateRoles"
            >保存</Button
          ></template
        >
      </Dialog>
      <ConfirmDialog
        v-model:open="confirm"
        :danger="target?.status === 'active'"
        :loading="busy"
        :title="(target?.status === 'active' ? '停用' : '启用') + '成员 ' + target?.name + '（#' + target?.id.slice(-6) + '）？'"
        :description="
          target?.status === 'active'
            ? '该成员在本商户的会话将立即失效，原有角色会保留。'
            : '成员可重新登录，按原角色访问本商户。'
        "
        @confirm="toggle"
      />
      <Drawer v-model:open="history" title="团队操作记录" description="显示最近 50 条团队操作。">
        <p v-if="!team.audit.length" class="text-sm text-muted-foreground">暂无操作记录</p>
        <div v-for="row in team.audit" :key="row.id" class="border-b border-border py-3 text-sm">
          <div>{{ events[row.action] ?? row.action }}<span v-if="row.target"> · {{ row.target }}</span></div>
          <div class="mt-1 text-xs text-muted-foreground">{{ row.actor }} · {{ formatDateTime(row.at) }}</div>
        </div>
      </Drawer>
    </template>
  </div>
</template>
