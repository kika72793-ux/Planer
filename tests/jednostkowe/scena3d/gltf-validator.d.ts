declare module 'gltf-validator' {
  export interface RaportWalidatora {
    issues: {
      numErrors: number;
      numWarnings: number;
      numInfos: number;
      messages: { code: string; message: string; severity: number; pointer?: string }[];
    };
    info: Record<string, unknown>;
  }
  export function validateBytes(
    dane: Uint8Array,
    opcje?: Record<string, unknown>,
  ): Promise<RaportWalidatora>;
}
