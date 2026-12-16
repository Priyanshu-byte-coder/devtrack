"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";

export default function GithubSignInButton() {
  const [isLoading, setIsLoading] = useState(false);

  const handleSignIn = async () => {
    if (isLoading) return;

    setIsLoading(true);

    try {
      await signIn("github", {
        callbackUrl: "/dashboard",
      });
    } catch (error) {
      console.error("GitHub sign-in failed:", error);
      setIsLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleSignIn}
      disabled={isLoading}
      className={`px-btn w-[calc(100%-8px)] max-w-full justify-center whitespace-normal py-3.5 text-center text-xs sm:text-sm ${
        isLoading ? "cursor-wait opacity-80" : "cursor-pointer"
      }`}
    >
      {isLoading ? (
        <>
          <svg
            className="h-4 w-4 shrink-0 animate-spin"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <circle
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
              opacity="0.25"
            />
            <path fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
          </svg>
          Redirecting…
        </>
      ) : (
        <>
          <span className="text-lg leading-none" aria-hidden="true">
            🐙
          </span>
          Continue with GitHub
        </>
      )}
    </button>
  );
}
