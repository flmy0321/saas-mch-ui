import type { RefundView } from '@/types'

/** 退款申请理由由商户填写，不能当作渠道失败原因。兼容旧接口及未留存原因的历史单。 */
export function refundFailureText(refund: Pick<RefundView, 'status' | 'failReason'>): string {
  if (refund.status !== 'FAILED') return ''
  return refund.failReason?.trim() || '未留存这笔退款的具体失败原因，请凭平台退款编号联系平台核查。'
}
