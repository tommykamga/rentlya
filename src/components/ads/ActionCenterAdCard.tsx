import AdCard from "./AdCard";

interface Props {
  /**
   * Total number of actions surfaced to the user. The ad only renders once
   * the user has seen several actions, never before an urgent one.
   */
  actionsCount: number;
  /** True if any current action is urgent/critical. We hide the ad in that case. */
  hasCritical?: boolean;
  /** Min actions before showing the ad. Defaults to 3. */
  threshold?: number;
  className?: string;
}

export default function ActionCenterAdCard({
  actionsCount,
  hasCritical = false,
  threshold = 3,
  className,
}: Props) {
  if (hasCritical) return null;
  if (!Number.isFinite(actionsCount) || actionsCount < threshold) return null;
  return <AdCard placement="action_center_after_actions" className={className} />;
}
