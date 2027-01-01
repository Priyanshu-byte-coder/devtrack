"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { Github } from "lucide-react";
import { setDoor } from "@/components/signin/door";

export default function GithubSignInButton() {
  const [isLoading, setIsLoading] = useState(false);

  const handleSignIn = async () => {
    if (isLoading) return;

    setIsLoading(true);
    setDoor("open");

    try {
      await signIn("github", {
        callbackUrl: "/dashboard",
      });
    } catch (error) {
      console.error("GitHub sign-in failed:", error);
      setIsLoading(false);
      setDoor("ajar");
    }
  };

  return (
    <button
      type="button"
      onClick={handleSignIn}
      onPointerEnter={() => setDoor("near")}
      onPointerLeave={() => !isLoading && setDoor("ajar")}
      disabled={isLoading}
      className="nd-btn si-go"
    >
      <Github aria-hidden="true" />
      {isLoading ? "Redirecting…" : "Continue with GitHub"}
    </button>
  );
}
