/**
 * The API reference at /docs: Swagger UI showing `/docs/openapi.json`. Swagger UI is a
 * pinned copy served from this host (`/docs/swagger-ui/`), so the page makes no
 * outside request; its spec validator, which would call swagger.io, is turned off.
 */
export class ApiDocsPage {
  #swaggerUi;
  #specUrl;
  #mountId;

  /**
   * @param {Function & { presets: { apis: unknown } }} swaggerUi the `SwaggerUIBundle` global
   * @param {string} specUrl
   * @param {string} mountId the id of the element Swagger UI fills
   */
  constructor(swaggerUi, specUrl, mountId) {
    this.#swaggerUi = swaggerUi;
    this.#specUrl = specUrl;
    this.#mountId = mountId;
  }

  start() {
    this.#swaggerUi({
      url: this.#specUrl,
      dom_id: `#${this.#mountId}`,
      deepLinking: true,
      presets: [this.#swaggerUi.presets.apis],
      validatorUrl: null,
      defaultModelsExpandDepth: 1,
      displayRequestDuration: true,
    });
  }
}
