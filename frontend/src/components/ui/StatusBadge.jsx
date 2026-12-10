const LABELS = {
  pending: 'Pending',
  approved: 'Approved',
  blocked: 'Blocked',
  rejected: 'Rejected',
  deleted: 'In trash',
  confirmed: 'Confirmed',
  declined: 'Declined',
};

/** Colored pill for host statuses and RSVP statuses. */
export default function StatusBadge({ status }) {
  return <span className={`badge badge-${status}`}>{LABELS[status] || status}</span>;
}
