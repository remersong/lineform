/** preview-client.ts, bundled for the browser (build-helper.mjs puts it in). */
declare module "preview-client-code" {
  const code: string;
  export default code;
}
declare module "esbuild-wasm/esm/browser.js" {
  export * from "esbuild-wasm";
}
