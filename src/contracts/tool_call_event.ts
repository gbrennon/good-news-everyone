/**
 * OMP event emitted immediately before a tool executes.
 */
export interface ToolCallEvent {
  readonly toolName: string;
  readonly input: Record<string, unknown>;
}
