"use client";

import React, { ErrorInfo, ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";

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
    <div className="flex h-full w-full flex-col items-center justify-center rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-center">
      <AlertTriangle className="h-8 w-8 text-[var(--destructive)] mb-3" />
      <p className="text-sm font-medium text-[var(--destructive)] mb-4">
        {fallbackMessage || t("fallbackMessage")}
      </p>
      <button
        onClick={onRetry}
        className="flex items-center gap-2 rounded-lg bg-[var(--destructive)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 transition-opacity"
      >
        <RefreshCw className="h-3 w-3" />
        {t("retry")}
      </button>
    </div>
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
