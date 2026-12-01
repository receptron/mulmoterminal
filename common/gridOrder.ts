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
// When the cell entered its current state, newest first unless `newest` is false. Working cells are
// not timed: their state flips with every tool call, and floating them on each flip makes the grid
// jitter. A cell whose time is not known counts as the oldest.
export const statusChangedAtKeySchema = z.object({ by: z.literal("statusChangedAt"), newest: z.boolean().default(true) });

export const gridOrderKeySchema = z.discriminatedUnion("by", [statusKeySchema, priorityKeySchema, statusChangedAtKeySchema]);
export type GridOrderKey = z.infer<typeof gridOrderKeySchema>;

export const BUILT_IN_ORDERS = ["manual", "auto", "priority"] as const;
export type BuiltInOrder = (typeof BUILT_IN_ORDERS)[number];

// The built-in orders. `auto` is attention-first: blocked, then done, then idle, then working.
export const BUILT_IN_ORDER_KEYS: Record<BuiltInOrder, readonly GridOrderKey[]> = {
  manual: [],
  auto: [{ by: "status", rank: [["blocked"], ["done"], ["idle"], ["working"]] }],
  priority: [{ by: "priority" }],
};

// A user-defined order, from `gridOrders` in the global config. The id is what the grid stores as
// its chosen order, so renaming the label is free and renaming the id is not.
export const GRID_ORDER_ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
export const GRID_ORDER_LABEL_MAX = 40;
export const GRID_ORDER_KEYS_MAX = 8;
export const GRID_ORDERS_MAX = 20;

export const gridOrderSchema = z.object({
  id: z.string().regex(GRID_ORDER_ID_RE),
  label: z
    .string()
    .transform((label) => label.trim().slice(0, GRID_ORDER_LABEL_MAX))
    .pipe(z.string().min(1)),
  keys: z.array(gridOrderKeySchema).min(1).max(GRID_ORDER_KEYS_MAX),
});
export type GridOrder = z.infer<typeof gridOrderSchema>;

/** The well-formed orders in `input`, the first of each id, at most GRID_ORDERS_MAX. A bad entry is
 *  dropped on its own, so one typo does not take the user's other orders with it. */
export function sanitizeGridOrders(input: unknown): GridOrder[] {
  if (!Array.isArray(input)) return [];
  const parsed = input.flatMap((entry: unknown) => {
    const result = gridOrderSchema.safeParse(entry);
    return result.success ? [result.data] : [];
  });
  return parsed.filter((order, i) => parsed.findIndex((other) => other.id === order.id) === i).slice(0, GRID_ORDERS_MAX);
}

// What the grid stores as its chosen order: a built-in one, or `custom:<id>` naming a user order.
const CUSTOM_ORDER_PREFIX = "custom:";
export type CustomOrderMode = `custom:${string}`;
export type GridOrderMode = BuiltInOrder | CustomOrderMode;

export const customOrderMode = (id: string): CustomOrderMode => `${CUSTOM_ORDER_PREFIX}${id}`;
const isBuiltInOrder = (value: unknown): value is BuiltInOrder => BUILT_IN_ORDERS.some((order) => order === value);
const isCustomOrderMode = (value: unknown): value is CustomOrderMode =>
  typeof value === "string" && value.startsWith(CUSTOM_ORDER_PREFIX) && GRID_ORDER_ID_RE.test(value.slice(CUSTOM_ORDER_PREFIX.length));
export const isGridOrderMode = (value: unknown): value is GridOrderMode => isBuiltInOrder(value) || isCustomOrderMode(value);

/** The user order `mode` names, or undefined for a built-in mode or an id the config no longer has. */
export const customOrderOf = (mode: GridOrderMode, orders: readonly GridOrder[]): GridOrder | undefined =>
  isBuiltInOrder(mode) ? undefined : orders.find((order) => customOrderMode(order.id) === mode);

/** The keys `mode` orders by. A user order the config no longer has orders as manual, without
 *  forgetting the choice, so restoring the entry brings the order back. */
export function orderKeysOf(mode: GridOrderMode, orders: readonly GridOrder[]): readonly GridOrderKey[] {
  if (isBuiltInOrder(mode)) return BUILT_IN_ORDER_KEYS[mode];
  return customOrderOf(mode, orders)?.keys ?? BUILT_IN_ORDER_KEYS.manual;
}
