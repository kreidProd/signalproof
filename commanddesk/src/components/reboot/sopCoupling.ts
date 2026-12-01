import type { RebootApprovalsPayload, RebootSopsPayload } from '../../types/domain';

export interface ClientSopSummary {
  adsDone: number;
  adsTotal: number;
  seoDone: number;
  seoTotal: number;
  checkpointsDone: number;
  checkpointsTotal: number;
  pendingApprovals: number;
}

export function summarizeClientSop(
  clientKey: string,
  sops: RebootSopsPayload | null,
  approvals: RebootApprovalsPayload | null,
): ClientSopSummary {
  const gates = (sops?.gates ?? []).filter((g) => g.client_key === clientKey);
  const adsGates = gates.filter((g) => g.sop_kind === 'ads');
  const seoGates = gates.filter((g) => g.sop_kind === 'seo');
  const checkpoints = (sops?.checkpoints ?? []).filter((c) => c.client_key === clientKey);
  const pendingApprovals = (approvals?.approvals ?? []).filter(
    (a) => a.client_key === clientKey && a.ui_state === 'Needs Kendall',
  ).length;

  return {
    adsDone: adsGates.filter((g) => g.status === 'approved').length,
    adsTotal: adsGates.length || 5,
    seoDone: seoGates.filter((g) => g.status === 'approved').length,
    seoTotal: seoGates.length || 7,
    checkpointsDone: checkpoints.filter((c) => c.captured).length,
    checkpointsTotal: checkpoints.length || 5,
    pendingApprovals,
  };
}
