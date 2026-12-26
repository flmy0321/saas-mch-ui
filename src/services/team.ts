import { request } from './http/client'

export interface Member {
  hint: string
  id: string
  name: string
  status: 'active' | 'disabled'
  owner: boolean
  version: string
  roles: string[]
}
export interface Role {
  id: string
  name: string
  version: string
  permissions: string[]
  appIds: string[] | null
  editable: boolean
  assignable: boolean
}
export interface Team {
  owner: true
  members: Member[]
  roles: Role[]
  apps: { id: string; name: string }[]
  permissions: string[]
  scoped: string[]
  audit: { id: string; action: string; at: string; actor: string; target: string }[]
}
export type Overview = Team | { owner: false; canAccept: boolean }
export type Action = 'role' | 'owner' | 'invite' | 'assign' | 'status'
export interface TeamReply {
  outcome: 'INVITED' | 'APPLIED' | 'ALREADY_OWNER'
}
export interface Preview {
  outcome: 'PREVIEW'
  merchantCode: string
  roleName: string
  existing: boolean
}

export async function getTeam(): Promise<Overview> {
  const data = await request<Overview>('/account/team')
  if (data?.owner === false && typeof data.canAccept === 'boolean') return data
  if (
    data?.owner !== true ||
    ![data.members, data.roles, data.apps, data.permissions, data.scoped, data.audit].every(Array.isArray) ||
    !data.roles.every(
      (r) => Array.isArray(r.permissions) && typeof r.assignable === 'boolean' && typeof r.editable === 'boolean',
    ) ||
    !data.members.every((m) => Array.isArray(m.roles) && typeof m.owner === 'boolean')
  )
    throw Error('无法识别团队数据')
  return data
}
export async function updateTeam(action: Action, body: unknown) {
  const reply = await request<TeamReply>('/account/team/' + action, { method: 'POST', body })
  if (
    reply?.outcome !== (action === 'invite' ? 'INVITED' : 'APPLIED') &&
    !(action === 'owner' && reply?.outcome === 'ALREADY_OWNER')
  )
    throw Error('操作结果待确认，请刷新核对')
  return reply
}
export async function joinTeam(body: Record<string, unknown>) {
  const result = await request<Preview | { outcome: 'APPLIED' }>('/auth/team-invitation', {
    method: 'POST',
    body,
    auth: { kind: 'anonymous' },
  })
  if (
    body.accept
      ? result?.outcome !== 'APPLIED'
      : result?.outcome !== 'PREVIEW' ||
        typeof result.existing !== 'boolean' ||
        !result.roleName ||
        !result.merchantCode
  )
    throw Error('无法确认邀请状态')
  return result
}

export const labels: Record<string, string> = {
  'merchant.read': '查看商户资料',
  'payments.read': '查询订单',
  'payments.export': '导出订单',
  'refunds.read': '查询退款',
  'refunds.create': '发起退款',
  'analytics.read': '经营分析',
  'stores.read': '查看门店',
  'stores.create': '创建门店',
  'stores.update': '编辑门店',
  'apps.read': '查看应用',
  'apps.manage': '管理应用',
  'keys.read': '查看密钥',
  'keys.create': '创建密钥',
  'keys.rotate': '轮换密钥',
  'keys.revoke': '撤销密钥',
  'webhooks.read': '查看回调',
  'webhooks.update': '配置回调',
  'webhooks.test': '测试回调',
  'webhooks.deliveries.read': '查看投递记录',
  'bills.read': '查看账单',
  'bills.download': '下载账单',
  'roles.manage': '管理角色',
  'members.manage': '管理成员',
  'roles.read': '查看角色',
  'members.read': '查看成员',
  'audit.read': '查看日志',
}
export const events: Record<string, string> = {
  'member.joined': '确认加入',
  'member.invited': '邀请成员',
  'member.disabled': '停用成员',
  'member.active': '启用成员',
  'member.roles.changed': '调整成员角色',
  'role.changed': '更新角色',
  'owner.invited': '邀请首位所有者',
  'owner.accepted': '接受所有者邀请',
}
