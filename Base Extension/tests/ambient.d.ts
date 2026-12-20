declare module "jsdom" {
  export class JSDOM {
    window: Window & typeof globalThis & { sessionStorage: Storage };
    constructor(html?: string, options?: Record<string, unknown>);
  }
}
