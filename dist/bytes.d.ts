export declare const isLowercaseHex: (value: unknown, byteLength?: number) => value is string;
export declare function hexToBytes(hex: string, byteLength: number, label: string): Uint8Array;
export declare function bytesToHex(bytes: Uint8Array): string;
export declare function utf8(value: string, label: string): Uint8Array;
export declare function u32be(value: number): Uint8Array;
export declare function u64be(value: number): Uint8Array;
export declare function concatBytes(...parts: readonly Uint8Array[]): Uint8Array;
/** `field(x) = u32be(byteLength(x)) ‖ x`. */
export declare const field: (bytes: Uint8Array) => Uint8Array;
