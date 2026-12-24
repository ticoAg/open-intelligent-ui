// react-ui and react-components import the highlighter with every Prism language
// and theme: about 230 KB gzip, on a page that may never show code. next.config.ts
// and the vite plugin point both imports here. The highlighter loads with the first
// code block, and each language when a block asks for it.
import { createElement, lazy, Suspense } from "react";

const Highlighter = lazy(() => import("react-syntax-highlighter/dist/esm/prism-async"));

/** The code shows plain until the highlighter is here. */
export function Prism({ children, ...props }) {
  return createElement(Suspense, { fallback: createElement("pre", null, createElement("code", null, children)) }, createElement(Highlighter, props, children));
}

export { default as oneLight } from "react-syntax-highlighter/dist/esm/styles/prism/one-light";
export { default as vscDarkPlus } from "react-syntax-highlighter/dist/esm/styles/prism/vsc-dark-plus";
