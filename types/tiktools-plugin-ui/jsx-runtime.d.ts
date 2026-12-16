/** Vue JSX runtime for install-time-lowered plugin components. */
import { Fragment } from 'vue';
import type { Component } from 'vue';
export { Fragment };
export declare function jsx(type: string | Component | typeof Fragment, props: Record<string, unknown>, key?: unknown): any;
export declare function jsxs(type: string | Component | typeof Fragment, props: Record<string, unknown>, key?: unknown): any;
export declare function jsxDEV(type: string | Component | typeof Fragment, props: Record<string, unknown>, key?: unknown): any;
/** React-compatible root export used by the automatic runtime when a key
 * follows a spread prop. Vue accepts `key` through the props object. */
export declare function createElement(type: string | Component | typeof Fragment, props?: Record<string, unknown> | null, ...children: unknown[]): any;
