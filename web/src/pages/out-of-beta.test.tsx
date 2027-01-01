import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SITE_VERSION } from "@shared/version";
import { ADAPTIVE } from "@/i18n/adaptive";
import About from "./about";
import Adaptive from "./adaptive";
import Privacy from "./privacy";

afterEach(cleanup);

/** The page's words without the release name, which is the only place a release may say "Beta". */
const words = () => (document.body.textContent ?? "").replaceAll(SITE_VERSION, "");

describe("out of beta", () => {
  it("/adaptive shows its title and the help section without a Beta label", () => {
    render(<Adaptive />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(ADAPTIVE.en.pageTitle);
    expect(screen.getByRole("heading", { name: ADAPTIVE.en.helpTitle })).toBeTruthy();
    expect(words()).not.toMatch(/\bbeta\b/i);
  });

  it("/about shows the release name and never calls the project a beta", () => {
    render(<About />);
    expect(screen.getAllByText(SITE_VERSION).length).toBeGreaterThan(0);
    expect(words()).not.toMatch(/\bbeta\b/i);
  });

  it("/privacy says who has a tester pass", () => {
    render(<Privacy />);
    expect(words()).toContain("only if you were given a tester code");
    expect(words()).not.toMatch(/\bbeta\b/i);
  });

  it("no language calls Adaptive Filtering a Beta", () => {
    for (const text of Object.values(ADAPTIVE)) expect(JSON.stringify(text)).not.toMatch(/\bbeta\b/i);
  });
});
