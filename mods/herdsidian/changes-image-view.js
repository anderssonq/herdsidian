// The image body of the Changes diff: one or two sides, each with a label, the picture or a notice, and a meta line.
// Plan: .spec/herdsidian-changes-images-plan.md (Decision 7). Pure drawing from imageModel (changes-images.js).
// No pointer handlers: a node kept from an older render does nothing. Colors are theme tokens only.
import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { RADIUS } from "./tokens.js";
import { PAD } from "./changes-images.js";


// A picture: the 1 px bordered box with the cached copy in it, then its size line.
function pictureSide(t, k, side) {
  return v_flex().id(`diff-image-${side.key}`).gap(4).flex_none().min_w(0)
    .child(div().id(`diff-image-label-${side.key}`).text_size(11.5).text_color(t.muted).child(side.label))
    .child(div().id(`diff-image-box-${side.key}`).w(side.w).h(side.h).flex_none().rounded(RADIUS.card).overflow_hidden()
      .border_1().border_color(k.line).child(image(side.rel).w(side.w).h(side.h)))
    .when(Boolean(side.meta), (el) => el.child(div().id(`diff-image-meta-${side.key}`).text_size(11).text_color(t.muted).child(side.meta)));
}

// A side that cannot show: its notice in the place of the picture.
function noticeSide(t, side) {
  return v_flex().id(`diff-image-${side.key}`).gap(4).flex_none().min_w(0)
    .child(div().id(`diff-image-label-${side.key}`).text_size(11.5).text_color(t.muted).child(side.label))
    .child(div().id(`diff-image-notice-${side.key}`).text_size(12).text_color(t.muted).child(side.text));
}

// -> Element. `model`: imageModel(image, width) = { layout: "row" | "stack", sides }.
export function imageBody(t, k, model) {
  const parts = model.sides.map((side) => (side.kind === "image" ? pictureSide(t, k, side) : noticeSide(t, side)));
  const frame = model.layout === "row" ? h_flex().gap(PAD).items_start() : v_flex().gap(PAD);
  return v_flex().id("diff-image").flex_1().min_h(0).overflow_y_scrollbar().p(PAD).child(frame.children(parts));
}
