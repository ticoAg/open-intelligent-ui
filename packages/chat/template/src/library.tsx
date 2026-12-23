import { defineComponent, library as baseLibrary, promptOptions as basePrompt } from "@ticoag/open-intelligent-ui/library";
import { z } from "zod/v4";

// The model reads the name, the description and the parameters, in this order.
// Only add parameters at the end: answers that are already saved keep working.
const OrderStatus = defineComponent({
  name: "OrderStatus",
  description: "How far an order has come",
  props: z.object({
    order: z.string().describe("Order number"),
    step: z.number().describe("0 ordered, 1 packed, 2 on its way, 3 delivered"),
    note: z.string().optional().describe("One short line, such as the expected day"),
  }),
  component: ({ props }) => (
    <div style={{ display: "grid", gap: 10 }}>
      <strong>{props.order}</strong>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
        {["Ordered", "Packed", "On its way", "Delivered"].map((label, i) => (
          <span key={label} style={{ borderTop: `4px solid ${i <= props.step ? "#16a34a" : "#d4d4d4"}`, paddingTop: 6, fontSize: 13 }}>{label}</span>
        ))}
      </div>
      {props.note && <span>{props.note}</span>}
    </div>
  ),
});

export const library = baseLibrary.extend({ components: { add: [OrderStatus] } });

// `npm run prompt` writes both into server/system-prompt.txt. Run it after every change here.
export const promptOptions = {
  ...basePrompt,
  additionalRules: [
    ...(basePrompt.additionalRules ?? []),
    "You are the support assistant of an online shop. Show an order with OrderStatus. Say so when you do not know something about an order; never make it up.",
  ],
};
