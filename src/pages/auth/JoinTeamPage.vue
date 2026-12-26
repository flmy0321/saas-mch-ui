<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { MailCheck } from '@lucide/vue'
import { joinTeam, type Preview } from '@/services/team'
import Card from '@/components/ui/Card.vue'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import FormField from '@/components/ui/FormField.vue'
const route = useRoute(),
  router = useRouter()
let token = route.hash.slice(1)
void router.replace({ path: '/join' })
const email = ref(''),
  password = ref(''),
  name = ref(''),
  confirm = ref(''),
  busy = ref(false),
  preview = ref<Preview>(),
  done = ref(false)
const error = ref(token ? '' : '请从邮件中的完整邀请链接打开此页面。')
async function submit() {
  if (busy.value || !token) return
  error.value = ''
  busy.value = true
  try {
    const data = { token, email: email.value.trim() }
    if (preview.value && !preview.value.existing && password.value !== confirm.value) throw Error('两次密码不一致')
    const result = await joinTeam(
      !preview.value
        ? data
        : preview.value.existing
          ? { ...data, accept: true }
          : { ...data, accept: true, name: name.value.trim(), password: password.value },
    )
    if (result.outcome === 'PREVIEW') preview.value = result
    else {
      token = ''
      done.value = true
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : '接受邀请失败'
  } finally {
    busy.value = false
    password.value = confirm.value = ''
  }
}
</script>
<template>
  <main class="grid min-h-dvh place-items-center bg-muted/40 p-5">
    <Card class="w-full max-w-md" body-class="space-y-5 p-7">
      <MailCheck class="size-8 text-primary" />
      <h1 class="text-xl font-semibold">{{ done ? '已加入商户' : '接受成员邀请' }}</h1>
      <template v-if="done"
        ><p class="text-sm text-muted-foreground">请使用邀请邮箱登录并选择对应商户。如已登录其他商户，请先退出。</p>
        <Button variant="primary" @click="router.replace('/login')">前往登录</Button></template
      >
      <form v-else class="space-y-4" @submit.prevent="submit">
        <FormField label="收到邀请的邮箱" for="email"
          ><Input id="email" v-model="email" type="email" autocomplete="email" required :disabled="!!preview"
        /></FormField>
        <template v-if="preview">
          <div class="rounded-md bg-muted p-3 text-sm break-all">
            商户号 {{ preview.merchantCode }}<br />分配角色 {{ preview.roleName }}
          </div>
          <p v-if="preview.existing" class="text-sm text-muted-foreground">该邮箱已有账号，加入后沿用原密码。</p>
          <template v-else>
            <FormField label="姓名" for="name"><Input id="name" v-model="name" required maxlength="40" /></FormField>
            <FormField label="设置密码" for="password" hint="12 至 128 个字符"
              ><Input
                id="password"
                v-model="password"
                type="password"
                autocomplete="new-password"
                minlength="12"
                maxlength="128"
                required
            /></FormField>
            <FormField label="再次输入密码" for="confirm"
              ><Input id="confirm" v-model="confirm" type="password" autocomplete="new-password" required
            /></FormField>
          </template>
        </template>
        <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
        <Button variant="primary" class="w-full" type="submit" :loading="busy" :disabled="!token">{{
          preview ? '确认加入' : '核对邀请'
        }}</Button>
      </form>
    </Card>
  </main>
</template>
