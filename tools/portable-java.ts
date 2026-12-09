/** A pinned portable Java runtime for one platform. */
export interface PortableJava {
  /** `process.platform` it runs on. */
  readonly platform: string;
  readonly url: string;
  readonly sha256: string;
  /** The folder the archive unpacks to. */
  readonly home: string;
}
