import { permanentRedirect } from "next/navigation";

/** An old address: the sign-in page says all of this now. */
export default function LoginRequiredPage() {
  permanentRedirect("/auth/signin");
}
