/** Every card can be seen as its own design or as a 3D universe made from the same data. */
export type InviteView = "card" | "cosmos";
/** ?xem=vu-tru opens a card in its universe view. */
export const VIEW_PARAM = "xem";
export const COSMOS_VALUE = "vu-tru";
/** Browser bar colour over each view. */
export const BAR_COLOR: Record<InviteView, string> = { card: "#6c1014", cosmos: "#05050d" };
