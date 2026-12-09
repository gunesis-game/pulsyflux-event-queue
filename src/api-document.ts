/** A security requirement of the OpenAPI document: alternatives, each naming schemes. */
type SecurityRequirement = Record<string, readonly string[]>;

/** The parts of the OpenAPI document (public/docs/openapi.json) the API's routers read at run time. */
export interface ApiDocument {
  readonly security?: readonly SecurityRequirement[];
  readonly paths: Record<string, Record<string, { readonly security?: readonly SecurityRequirement[] }>>;
}
