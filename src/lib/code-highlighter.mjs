// react-ui and react-components import the highlighter with every Prism language
// and theme: about 230 KB gzip, on a page that may never show code. next.config.ts
// points their imports here, and the languages load with the first code block.
export { default as Prism } from "react-syntax-highlighter/dist/esm/prism-async";
export { default as oneLight } from "react-syntax-highlighter/dist/esm/styles/prism/one-light";
export { default as vscDarkPlus } from "react-syntax-highlighter/dist/esm/styles/prism/vsc-dark-plus";
