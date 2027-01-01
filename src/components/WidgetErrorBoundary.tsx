"use client";

import React, { ErrorInfo, ReactNode } from "react";
import { useTranslations } from "next-intl";
import { WidgetMessage } from "@/components/dashboard/Widget";

interface Props {
  children: ReactNode;
  fallbackMessage?: string;
}

interface State {
  hasError: boolean;
}

function WidgetErrorFallback({
  fallbackMessage,
  onRetry,
}: {
  fallbackMessage?: string;
  onRetry: () => void;
}) {
  const t = useTranslations("dashboard.widgetError");
  return (
    <WidgetMessage
      error
      action={
        <button type="button" onClick={onRetry} className="nd-btn nd-btn-alt">
          {t("retry")}
        </button>
      }
    >
      <p>{fallbackMessage || t("fallbackMessage")}</p>
    </WidgetMessage>
  );
}

class WidgetErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(_: Error): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("WidgetErrorBoundary caught an error:", error, errorInfo);
  }

  handleRetry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <WidgetErrorFallback
          fallbackMessage={this.props.fallbackMessage}
          onRetry={this.handleRetry}
        />
      );
    }

    return this.props.children;
  }
}

export default WidgetErrorBoundary;
