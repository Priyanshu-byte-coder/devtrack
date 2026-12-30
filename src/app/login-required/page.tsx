import GithubSignInButton from "@/components/GithubSignInButton";
import PageHero from "@/components/nd/PageHero";
import GateStage from "@/components/signin/GateStage";
import "@/components/signin/signin.css";

export default function LoginRequiredPage() {
  return (
    <main className="nd-frame">
      <PageHero
        className="si-hero"
        title="Unlock DevTrack Features"
        stage={<GateStage />}
      >
        <GithubSignInButton />
        <p>
          Sign in with your GitHub account to access premium features like{" "}
          <strong>streak tracking</strong>, <strong>PR analytics</strong>, and
          custom coding goals.
        </p>
        <p>
          <a
            href="https://github.com/Priyanshu-byte-coder/devtrack"
            target="_blank"
            rel="noopener noreferrer"
            className="nd-link"
          >
            View project on GitHub
          </a>
        </p>
      </PageHero>
    </main>
  );
}
