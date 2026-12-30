<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import { RouterLink, useRoute } from 'vue-router'
import { ArrowLeft, FileSearch, Info } from '@lucide/vue'
import PageHeader from '@/components/layout/PageHeader.vue'
import Card from '@/components/ui/Card.vue'
import Button from '@/components/ui/Button.vue'
import Skeleton from '@/components/ui/Skeleton.vue'
import ErrorState from '@/components/ui/ErrorState.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import DescriptionList from '@/components/ui/DescriptionList.vue'
import CopyButton from '@/components/ui/CopyButton.vue'
import MoneyDisplay from '@/components/business/MoneyDisplay.vue'
import { refundFailureText } from '@/services/refund/failure'
import RefundStatusBadge from '@/components/business/RefundStatusBadge.vue'
import WebhookDeliveryList from '@/components/business/WebhookDeliveryList.vue'
import { useAsync } from '@/composables/useAsync'
import { api, ApiError } from '@/services/api'
import { formatDateTime } from '@/utils/format'

const route = useRoute()
const id = computed(() => String(route.params.id))
const detail = useAsync(() => api.refunds.get(id.value))
const deliveries = useAsync(() => api.webhooks.deliveriesFor(id.value, { page: 1, pageSize: 20 }))
const r = computed(() => detail.data.value?.refund ?? null)
const notFound = computed(() => detail.error.value?.includes('不存在'))

const items = computed(() => {
  const x = r.value
  if (!x) return []
  return [
    { key: 'id', label: '平台退款编号', value: x.id },
    { key: 'merchantRefundNo', label: '商户退款编号', value: x.merchantRefundNo },
    { key: 'paymentId', label: '原支付订单号', value: x.paymentId },
    { key: 'store', label: '门店', value: x.storeName },
    { key: 'reason', label: '申请退款原因', value: x.reason ?? '—' },
    { key: 'createdAt', label: '申请时间', value: formatDateTime(x.createdAt) },
    // finishedAt 仅为 SUCCESS/FAILED/CLOSED 的来源终态时间，其他状态或来源为空时为 null，不推算
    { key: 'finishedAt', label: '终态时间', value: x.finishedAt ? formatDateTime(x.finishedAt) : '—' },
  ]
})

const confirmOpen = ref(false)
const closing = ref(false)
const pendingId = ref('')
const endMessage = ref('')
watch(id, () => {
  confirmOpen.value = false
  endMessage.value = ''
})

async function closeRefund() {
  const no = id.value
  if (!api.refunds.close || closing.value || pendingId.value === no || r.value?.id !== no || r.value.status !== 'SUSPENDED') return
  closing.value = true
  endMessage.value = ''
  try {
    const result = await api.refunds.close(no)
    if (id.value !== no) return
    pendingId.value = no
    if (result.status === 'CLOSED') await refreshRefund()
    else endMessage.value = '已提交结束请求，待渠道确认。请稍后点击「刷新状态」。'
  } catch (error) {
    if (id.value !== no) return
    if (error instanceof ApiError && [400, 401, 403, 404, 409].includes(error.httpStatus ?? 0)) {
      endMessage.value = error.message
    } else {
      pendingId.value = no
      endMessage.value = '结束结果待确认，请刷新原退款状态，勿重复提交。'
    }
  } finally {
    closing.value = false
    confirmOpen.value = false
  }
}

async function refreshRefund() {
  await Promise.all([detail.reload(), deliveries.reload()])
  if (r.value?.status !== 'SUSPENDED') endMessage.value = ''
}

const statusHint = computed(() => {
  switch (r.value?.status) {
    case 'PROCESSING':
    case 'CREATED':
      return '退款正在渠道处理中，通常 1-3 个工作日内完成，结果会通过 Webhook 通知。'
    case 'SUSPENDED':
      return '退款已中断，仍占用可退额度。确认结束后，这笔退款将不再继续。'
    case 'CLOSED':
      return '退款已关闭，本笔占用的可退额度已释放。'
    default:
      return ''
  }
})
</script>

<template>
  <div class="flex flex-col gap-5">
    <EmptyState v-if="notFound" :icon="FileSearch" title="退款记录不存在" description="请检查退款编号是否正确。" class="py-28">
      <Button :as="RouterLink" to="/refunds" variant="primary">返回退款列表</Button>
    </EmptyState>
    <ErrorState v-else-if="detail.error.value" :message="detail.error.value" class="py-28" @retry="detail.reload()" />

    <template v-else>
      <PageHeader :breadcrumb="[{ label: '退款订单', to: '/refunds' }, { label: '退款详情' }]">
        <template #title>
          <div class="flex flex-wrap items-center gap-3">
            <Button :as="RouterLink" to="/refunds" variant="ghost" size="icon" class="size-8" aria-label="返回退款列表">
              <ArrowLeft aria-hidden="true" />
            </Button>
            <h1 class="text-xl font-semibold tracking-tight">退款详情</h1>
            <RefundStatusBadge v-if="r" :status="r.status" />
          </div>
        </template>
        <template #meta>
          <span v-if="r" class="flex items-center gap-1 font-mono text-[13px] text-muted-foreground">{{ r.id }}<CopyButton :value="r.id" /></span>
          <Skeleton v-else class="h-4 w-56" />
        </template>
        <template #actions>
          <Button :disabled="closing || detail.loading.value" @click="refreshRefund">刷新状态</Button>
          <Button v-if="r" :as="RouterLink" :to="`/payments/${r.paymentId}`">查看原支付订单</Button>
        </template>
      </PageHeader>

      <div class="grid gap-5 xl:grid-cols-3">
        <div class="flex min-w-0 flex-col gap-5 xl:col-span-2">
          <Card padded>
            <Skeleton v-if="!r" class="h-14 w-48" />
            <template v-else>
              <p class="text-[13px] text-muted-foreground">退款金额</p>
              <MoneyDisplay :amount="r.amount" size="xl" class="mt-1 block" />
              <div
                v-if="r.status === 'FAILED'"
                role="alert"
                class="mt-4 flex items-start gap-2 rounded-md bg-danger-soft px-3 py-3 text-sm leading-relaxed text-danger"
              >
                <Info class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <div class="min-w-0">
                  <p class="font-medium">失败原因</p>
                  <p class="mt-1 [overflow-wrap:anywhere]">{{ refundFailureText(r) }}</p>
                </div>
              </div>
              <p
                v-else-if="statusHint"
                class="mt-4 flex items-start gap-2 rounded-md bg-muted px-3 py-2 text-[13px] leading-relaxed text-muted-foreground"
              >
                <Info class="mt-0.5 size-4 shrink-0" aria-hidden="true" />{{ statusHint }}
              </p>
              <div v-if="api.refunds.close && r.id === id && r.status === 'SUSPENDED'" class="mt-4 flex flex-wrap items-center gap-3">
                <Button v-if="pendingId !== id" variant="danger" :disabled="detail.loading.value || closing" @click="confirmOpen = true">结束退款</Button>
                <span v-if="endMessage" role="status" class="text-sm text-muted-foreground">{{ endMessage }}</span>
                <ConfirmDialog v-model:open="confirmOpen" title="确认结束这笔退款？" danger confirm-text="确认结束" :loading="closing"
                  description="渠道确认关闭后，这笔退款将不再退回给付款人。此操作无法撤销。" @confirm="closeRefund">
                  <p class="break-all text-sm">平台退款号 {{ r.id }}</p>
                  <MoneyDisplay :amount="r.amount" size="xl" class="mt-2 block" />
                </ConfirmDialog>
              </div>
            </template>
          </Card>

          <Card title="退款信息">
            <div v-if="!r" class="grid gap-4 sm:grid-cols-2"><Skeleton v-for="i in 6" :key="i" class="h-10" /></div>
            <DescriptionList v-else :items="items" :cols="2">
              <template #id="{ item }">
                <span class="flex items-center gap-1 font-mono text-[13px]">{{ item.value }}<CopyButton :value="item.value!" /></span>
              </template>
              <template #merchantRefundNo="{ item }">
                <span v-if="item.value" class="font-mono text-[13px]">{{ item.value }}</span>
                <span v-else class="text-muted-foreground">—</span>
              </template>
              <template #paymentId="{ item }">
                <RouterLink :to="`/payments/${item.value}`" class="font-mono text-[13px] text-primary hover:underline">{{ item.value }}</RouterLink>
              </template>
              <template #store>
                <RouterLink v-if="r.storeId" :to="`/stores/${r.storeId}`" class="text-primary hover:underline">{{ r.storeName ?? r.storeId }}</RouterLink>
                <span v-else class="text-muted-foreground">{{ r.storeName ?? '—' }}</span>
              </template>
            </DescriptionList>
          </Card>

        </div>

        <Card title="Webhook 通知" description="与该退款相关的事件通知" body-class="p-0">
          <WebhookDeliveryList :items="deliveries.data.value?.items ?? []" :total="deliveries.data.value?.total" :resource-id="id" :loading="deliveries.loading.value" :error="deliveries.error.value" @retry="deliveries.reload()" />
        </Card>
      </div>
    </template>
  </div>
</template>
