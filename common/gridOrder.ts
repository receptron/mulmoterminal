// What a grid order is made of: a list of keys, compared in turn, with the manual order as the
// last tie-break (plans/feat-3668-custom-grid-order.md). The built-in orders are key lists too,
// so a user-defined order and the built-in ones cannot disagree about what a key means.
//
// In common/ because the server validates the user's orders from the global config and the UI
// sorts by them.
import { z } from "zod";

// The cell states a `status` key can rank. The grid's `AttentionStatus` must stay assignable to
// this; the comparator in the UI is what fails to compile when a state is added to one side only.
export const GRID_ORDER_STATUSES = ["blocked", "done", "idle", "working"] as const;

export const gridOrderStatusSchema = z.enum(GRID_ORDER_STATUSES);
export type GridOrderStatus = z.infer<typeof gridOrderStatusSchema>;

// Each inner list is one rank, so `[["blocked", "done"]]` puts the two side by side.
export const statusKeySchema = z.object({ by: z.literal("status"), rank: z.array(z.array(gridOrderStatusSchema)) });
// The directory's `orderPriority`, smallest first.
export const priorityKeySchema = z.object({ by: z.literal("priority") });

export const gridOrderKeySchema = z.discriminatedUnion("by", [statusKeySchema, priorityKeySchema]);
export type GridOrderKey = z.infer<typeof gridOrderKeySchema>;

export const BUILT_IN_ORDERS = ["manual", "auto", "priority"] as const;
export type BuiltInOrder = (typeof BUILT_IN_ORDERS)[number];

// The built-in orders. `auto` is attention-first: blocked, then done, then idle, then working.
export const BUILT_IN_ORDER_KEYS: Record<BuiltInOrder, readonly GridOrderKey[]> = {
  manual: [],
  auto: [{ by: "status", rank: [["blocked"], ["done"], ["idle"], ["working"]] }],
  priority: [{ by: "priority" }],
};
