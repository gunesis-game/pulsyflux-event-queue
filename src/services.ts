import { Container } from "./container.ts";

/**
 * The one Container of this Worker copy, shared by every request it serves, so
 * in-memory schemas and Access's keys survive between them. Only the handler files
 * of the generated API layer (src/api/handlers/) import it.
 */
export const services = new Container();
