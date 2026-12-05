declare module "react-test-renderer" {
  import type { ReactElement } from "react";

  export interface ReactTestInstance {
    type: unknown;
    props: Record<string, any>;
    children: Array<ReactTestInstance | string>;
    findAllByType(type: unknown): ReactTestInstance[];
    findByType(type: unknown): ReactTestInstance;
    findByProps(props: Record<string, unknown>): ReactTestInstance;
    findAllByProps(props: Record<string, unknown>): ReactTestInstance[];
  }

  export interface ReactTestRenderer {
    root: ReactTestInstance;
    toJSON(): unknown;
    unmount(): void;
    update(nextElement: ReactElement): void;
  }

  export function create(nextElement: ReactElement): ReactTestRenderer;
  export function act(callback: () => void | Promise<void>): Promise<void> | void;

  namespace TestRenderer {
    export type ReactTestRenderer = import("react-test-renderer").ReactTestRenderer;
    export type ReactTestInstance = import("react-test-renderer").ReactTestInstance;
  }

  const TestRenderer: {
    create: typeof create;
    act: typeof act;
  };
  export default TestRenderer;
}
