/// <reference types="vite/client" />

declare const __APP_BUILD_TIMESTAMP__: number;
declare const __DEV_AUTH_BYPASS__: boolean;

declare module "heic2any" {
  interface Heic2AnyOptions {
    blob: Blob;
    toType?: string;
    quality?: number;
  }

  function heic2any(options: Heic2AnyOptions): Promise<Blob | Blob[]>;
  export default heic2any;
}
