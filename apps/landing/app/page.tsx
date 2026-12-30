import { Differs } from "../components/differs";
import { Features } from "../components/features";
import { Footer } from "../components/footer";
import { Hero } from "../components/hero";
import { Nav } from "../components/nav";
import { PackagesTable } from "../components/packages-table";
import { Pipeline } from "../components/pipeline";
import { Quickstart } from "../components/quickstart";

export default function Page() {
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-cream focus:px-4 focus:py-2 focus:text-ink"
      >
        Skip to content
      </a>
      <Nav />
      <main id="main">
        <Hero />
        <Features />
        <Pipeline />
        <Quickstart />
        <Differs />
        <PackagesTable />
      </main>
      <Footer />
    </>
  );
}
