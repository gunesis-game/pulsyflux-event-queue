/** Starting points for the schema maker. */
export class SchemaTemplates {
  list() {
    return [
      {
        key: "order",
        label: "Order",
        icon: "🧾",
        channel: "orders",
        schema: {
          type: "object",
          title: "Order placed",
          properties: {
            order_id: { type: "string", pattern: "^A-[0-9]{4}$" },
            customer: { type: "string", format: "email" },
            total: { type: "number", minimum: 0, maximum: 10000 },
            currency: { enum: ["EUR", "USD", "ZAR"] },
            items: {
              type: "array",
              minItems: 1,
              maxItems: 5,
              items: {
                type: "object",
                properties: { sku: { type: "string", minLength: 3, maxLength: 12 }, qty: { type: "integer", minimum: 1, maximum: 9 } },
                required: ["sku", "qty"],
                additionalProperties: false,
              },
            },
          },
          required: ["order_id", "customer", "total", "currency", "items"],
          additionalProperties: false,
        },
      },
      {
        key: "chat",
        label: "Chat message",
        icon: "💬",
        channel: "chat",
        schema: {
          type: "object",
          properties: {
            room: { enum: ["general", "random", "support"] },
            author: { type: "string", minLength: 2, maxLength: 20 },
            text: { type: "string", minLength: 1, maxLength: 280 },
            sent_at: { type: "string", format: "date-time" },
          },
          required: ["room", "author", "text"],
          additionalProperties: false,
        },
      },
      {
        key: "sensor",
        label: "Sensor reading",
        icon: "🌡️",
        channel: "sensors",
        schema: {
          type: "object",
          properties: {
            device: { type: "string", format: "uuid" },
            temperature_c: { type: "number", minimum: -40, maximum: 85 },
            humidity: { type: "integer", minimum: 0, maximum: 100 },
            online: { type: "boolean" },
          },
          required: ["device", "temperature_c"],
          additionalProperties: false,
        },
      },
      {
        key: "blank",
        label: "Blank",
        icon: "✳️",
        channel: "",
        schema: {
          type: "object",
          properties: { message: { type: "string", maxLength: 100 } },
          required: ["message"],
          additionalProperties: false,
        },
      },
    ];
  }
}
