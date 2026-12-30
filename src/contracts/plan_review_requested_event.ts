/** OMP event emitted when an interactive plan review is presented. */
export interface PlanReviewRequestedEvent {
  readonly type: "plan_review_requested";
  readonly reviewId: string;
  readonly sessionId: string;
  readonly title: string;
  readonly planFilePath: string;
  readonly planContent: string;
}
