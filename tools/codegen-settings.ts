/** Where Swagger Codegen reads and writes, relative to the repository root. */
export interface CodegenSettings {
  /** The OpenAPI document. */
  readonly spec: string;
  /** Our Handlebars templates, named after the typescript-angular templates they replace. */
  readonly templates: string;
  /** Where the generator writes, before the files we keep are copied. */
  readonly staging: string;
  /** Where the generated API code goes (git-ignored). */
  readonly output: string;
  /** The API library's class that implements ApiImplementation, and its module as seen from `output`. */
  readonly implementationClass: string;
  readonly implementationModule: string;
  /** Generator output → our file name, for the supporting files we keep. */
  readonly supportingFiles: Readonly<Record<string, string>>;
}
