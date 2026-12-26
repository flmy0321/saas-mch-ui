<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ShieldCheck, Users } from '@lucide/vue'
import { labels, type Role, type Team } from '@/services/team'
import Card from '@/components/ui/Card.vue'
import Drawer from '@/components/ui/Drawer.vue'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import FormField from '@/components/ui/FormField.vue'
import Checkbox from '@/components/ui/Checkbox.vue'
import Select from '@/components/ui/Select.vue'
import Switch from '@/components/ui/Switch.vue'

const props = defineProps<{ team: Team; busy: boolean }>()
const emit = defineEmits<{ save: [value: unknown] }>()
const create = defineModel<boolean>('create', { default: false })
const open = ref(false),
  current = ref<Role>(),
  name = ref(''),
  permissions = ref<string[]>([]),
  apps = ref<string[]>([]),
  limited = ref(false)
const readonly = computed(() => !!current.value && !current.value.editable)
const template = ref('')
const templates: Record<string, string[]> = {
  开发人员: [
    'merchant.read',
    'apps.read',
    'keys.read',
    'keys.create',
    'keys.rotate',
    'keys.revoke',
    'webhooks.read',
    'webhooks.update',
    'webhooks.test',
    'webhooks.deliveries.read',
  ],
  财务人员: [
    'merchant.read',
    'payments.read',
    'payments.export',
    'refunds.read',
    'analytics.read',
    'bills.read',
    'bills.download',
  ],
  门店运营: ['merchant.read', 'stores.read', 'stores.create', 'stores.update', 'payments.read', 'refunds.read'],
  退款操作员: ['merchant.read', 'payments.read', 'refunds.read', 'refunds.create'],
  只读人员: ['merchant.read', 'payments.read', 'refunds.read', 'stores.read', 'analytics.read'],
}
function useTemplate(value: string) {
  if (!name.value || name.value === template.value) name.value = value
  template.value = value
  permissions.value = (templates[value] ?? []).filter((p) => props.team.permissions.includes(p))
}
const groups = [
  ['交易与退款', 'payments', 'refunds'],
  ['商户与门店', 'merchant', 'stores'],
  ['报表与账单', 'analytics', 'bills'],
  ['应用与密钥', 'apps', 'keys'],
  ['Webhook', 'webhooks'],
  ['团队与安全', 'roles', 'members', 'audit'],
]
const sections = computed(() =>
  groups
    .map(([title, ...prefixes]) => ({
      title,
      items: (readonly.value ? permissions.value : props.team.permissions).filter((p) =>
        prefixes.some((k) => p.startsWith(k + '.')),
      ),
    }))
    .filter((s) => s.items.length),
)
function edit(role?: Role) {
  template.value = ''
  current.value = role
  name.value = role?.name ?? ''
  permissions.value = [...(role?.permissions ?? [])]
  limited.value = !!role?.appIds
  apps.value = [...(role?.appIds ?? [])]
  open.value = true
}
watch(create, (value) => {
  if (value) {
    edit()
    create.value = false
  }
})
const incompatible = computed(() => limited.value && permissions.value.some((p) => !props.team.scoped.includes(p)))
const count = (r: Role) => props.team.members.filter((m) => m.roles.includes(r.id)).length
const toggle = (list: string[], item: string, checked: boolean) =>
  checked ? [...list, item] : list.filter((p) => p !== item)
const valid = computed(
  () => name.value.trim() && permissions.value.length && (!limited.value || apps.value.length) && !incompatible.value,
)
function submit() {
  if (!valid.value || readonly.value || props.busy) return
  emit('save', {
    id: current.value?.id ?? null,
    version: current.value?.version ?? null,
    name: name.value.trim(),
    permissions: permissions.value,
    appIds: limited.value ? apps.value : null,
  })
}
</script>
<template>
  <div class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
    <Card v-for="r in team.roles" :key="r.id" body-class="flex h-full flex-col gap-4">
      <div class="flex items-center gap-3">
        <span class="rounded-lg bg-accent p-2 text-primary"><ShieldCheck class="size-5" /></span>
        <div class="min-w-0">
          <h3 class="truncate text-sm font-semibold">{{ r.name }}</h3>
          <p class="mt-0.5 text-xs text-muted-foreground">
            {{ r.appIds ? r.appIds.length + ' 个应用' : '全部应用' }} · {{ r.permissions.length }} 项权限
          </p>
        </div>
      </div>
      <div class="flex flex-1 flex-wrap content-start gap-1.5">
        <span
          v-for="p in r.permissions.slice(0, 5)"
          :key="p"
          class="rounded bg-muted px-2 py-1 text-xs text-muted-foreground"
          >{{ labels[p] ?? p }}</span
        ><span v-if="r.permissions.length > 5" class="p-1 text-xs text-muted-foreground"
          >+{{ r.permissions.length - 5 }}</span
        >
      </div>
      <div class="flex items-center justify-between border-t border-border pt-3">
        <span class="flex items-center gap-1.5 text-xs text-muted-foreground"
          ><Users class="size-3.5" />{{ count(r) }} 位成员</span
        ><Button size="sm" variant="link" @click="edit(r)">{{ r.editable ? '编辑角色' : '查看权限' }}</Button>
      </div>
    </Card>
  </div>
  <Drawer
    v-model:open="open"
    :title="!current ? '新建角色' : readonly ? '角色权限' : '编辑角色'"
    :description="
      readonly
        ? '此角色仅供查看。'
        : current
          ? '保存后将影响使用该角色的 ' + count(current) + ' 位成员。'
          : '分配角色后，成员可以使用下方勾选的功能。'
    "
  >
    <div class="space-y-6">
      <FormField v-if="!current" label="权限模板" for="template" hint="可选。切换模板会重置勾选的权限。"
        ><Select
          id="template"
          :model-value="template"
          :options="Object.keys(templates).map((value) => ({ value, label: value }))"
          placeholder="自定义权限"
          @update:model-value="useTemplate"
      /></FormField>
      <FormField label="角色名称" for="role-name"
        ><Input id="role-name" v-model="name" maxlength="40" :disabled="readonly" placeholder="例如，支付开发人员"
      /></FormField>
      <div class="rounded-lg border border-border p-3">
        <div class="flex items-center justify-between text-sm">
          <span>限定应用范围</span
          ><Switch v-model="limited" aria-label="限定应用范围" :disabled="readonly || !team.apps.length" />
        </div>
        <p v-if="!limited" class="mt-1 text-xs text-muted-foreground">适用于当前及今后新增的全部应用和门店。</p>
        <template v-else
          ><label v-for="app in team.apps" :key="app.id" class="mt-3 flex items-center gap-2 break-all text-xs"
            ><Checkbox
              :disabled="readonly"
              :model-value="apps.includes(app.id)"
              @update:model-value="(v) => (apps = toggle(apps, app.id, v))"
            />{{ app.name }}</label
          >
          <p v-if="incompatible" class="mt-2 text-xs text-danger">请取消勾选不支持限定应用的权限。</p>
        </template>
      </div>
      <section v-for="group in sections" :key="group.title">
        <h3 class="mb-3 text-[13px] font-medium text-muted-foreground">{{ group.title }}</h3>
        <div class="grid grid-cols-2 gap-3">
          <label
            v-for="p in group.items"
            :key="p"
            class="flex cursor-pointer items-center gap-2 text-[13px]"
            :class="{ 'text-muted-foreground': limited && !team.scoped.includes(p) }"
            ><Checkbox
              :model-value="permissions.includes(p)"
              :disabled="readonly || (limited && !team.scoped.includes(p) && !permissions.includes(p))"
              @update:model-value="(v) => (permissions = toggle(permissions, p, v))"
            />{{ labels[p] ?? p }}</label
          >
        </div>
      </section>
    </div>
    <template #footer
      ><Button @click="open = false">{{ readonly ? '关闭' : '取消' }}</Button
      ><Button v-if="!readonly" variant="primary" :disabled="!valid" :loading="busy" @click="submit"
        >保存角色</Button
      ></template
    >
  </Drawer>
</template>
