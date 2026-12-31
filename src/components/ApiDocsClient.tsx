"use client";

import { useRef, useState } from "react";
import SwaggerUI from "swagger-ui-react";
import "swagger-ui-react/swagger-ui.css";
import SectionMenu from "@/components/doc/SectionMenu";
import "@/components/doc/api.css";

/** The parts of Swagger's plugin system used here; it ships no types. */
interface Swagger {
  specSelectors: {
    taggedOperations(): { keySeq(): { toJS(): string[] } };
  };
  layoutActions: { parseDeepLinkHash(hash: string): void };
}

/** The interactive explorer. Kept apart so the page can export metadata. */
export default function ApiDocsClient() {
  const swagger = useRef<Swagger | null>(null);
  const [groups, setGroups] = useState<string[]>([]);

  return (
    <div className="doc-body api">
      <SectionMenu
        items={groups.map((title) => ({
          id: `operations-tag-${title}`,
          title,
          href: `#/${title}`,
        }))}
        // Only the groups near the screen are in the page, so a plain link
        // has nowhere to go: Swagger knows where the others would be.
        onJump={(href) =>
          swagger.current?.layoutActions.parseDeepLinkHash(href)
        }
      />
      <div>
        <SwaggerUI
          url="/openapi.yaml"
          deepLinking
          onComplete={(system: Swagger) => {
            swagger.current = system;
            setGroups(system.specSelectors.taggedOperations().keySeq().toJS());
          }}
        />
      </div>
    </div>
  );
}
