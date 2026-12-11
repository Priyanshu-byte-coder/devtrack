"use client";

import SwaggerUI from "swagger-ui-react";
import "swagger-ui-react/swagger-ui.css";

/** The interactive explorer. Kept apart so the page can export metadata. */
export default function ApiDocsClient() {
  return <SwaggerUI url="/openapi.yaml" />;
}
