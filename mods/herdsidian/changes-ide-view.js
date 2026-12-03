// The helpers of the Changes tab in two columns (plan: .spec/herdsidian-changes-ide-plan.md, Decisions 3 and 4): the frame,
// the card's band, the placeholder and the selected-row mark. No state: changes-view.js owns it and passes what it draws.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { IDE, SELECT_TEXT } from "./changes-ide.js";

// `changes-ide`: exactly two children. The 1 px line is the list column's right border, so the diff column is the width left.
// `items_stretch`: h_flex centers its children, and a column must take the full height to scroll on its own.
// `flex_basis(0)` with `flex_1()`: the diff column takes the rest whatever its content asks.
// `parts`: { head, list, diff } (the head and list nodes of the one-column view, and diff-view or idePlaceholder(t)).
export const ideFrame = (k, { head, list, diff }) =>
  h_flex().id("changes-ide").flex_1().min_h(0).items_stretch()
    .child(v_flex().id("changes-ide-list").w(IDE.list).flex_none().min_h(0).border_r(1).border_color(k.line).child(head).child(list))
    .child(v_flex().id("changes-ide-diff").flex_1().flex_basis(0).min_w(0).min_h(0).child(diff));

// The card or the result, once, over both columns; capped so Cancel and Discard stay near the text.
export const ideBand = (card) =>
  div().id("changes-ide-band").flex_none().px(6).pt(6).child(div().max_w(IDE.band).child(card));

// Nothing is open: no read starts.
export const idePlaceholder = (t) =>
  div().id("changes-ide-empty").flex_1().min_h(0).flex().items_center().justify_center().text_size(12).text_color(t.muted).child(SELECT_TEXT);

// The selected row: the fill and a 2 px bar inside it. `sk`: selectTokens(t). The row builder gives the name sk.text and
// leaves out the hover fill: the fill here is the row's only background.
export const selectRow = (row, sk) =>
  row.relative().bg(sk.fill).child(div().id("changes-ide-bar").absolute().left(0).top(5).bottom(5).w(2).bg(sk.bar));
