"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import {
  ArrowRight,
  Bot,
  ShieldCheck,
  Target,
  ThumbsDown,
  ThumbsUp,
  Trophy,
} from "lucide-react";
import MangoIcon from "@/components/MangoIcon";
import "./landing.css";

type SectionId = "top" | "features" | "steps" | "parents";

const NAV_ITEMS: { id: SectionId; label: string }[] = [
  { id: "top", label: "Overview" },
  { id: "features", label: "Features" },
  { id: "steps", label: "How it works" },
  { id: "parents", label: "For parents" },
];

const FEATURES = [
  {
    title: "An AI teacher",
    description:
      "Answers your questions any time and explains ideas in different ways until they click.",
    iconBg: "bg-[#ffa11f]",
    iconColor: "text-[#10292e]",
    Icon: Bot,
  },
  {
    title: "A path that fits you",
    description:
      "Lessons adjust to your level and progress, so it is never boring or too hard.",
    iconBg: "bg-[#118a80]",
    iconColor: "text-white",
    Icon: Target,
  },
  {
    title: "Challenges & points",
    description:
      "Learn by playing: mini projects, badges, and daily progress tracking.",
    iconBg: "bg-[#f25c78]",
    iconColor: "text-white",
    Icon: Trophy,
  },
] as const;

const STEPS = [
  {
    num: "01",
    title: "Sign up & find your level",
    description: "A quick intro tells ALMA where to begin with you.",
  },
  {
    num: "02",
    title: "Learn with your teacher",
    description:
      "Interactive whiteboard lessons with exercises and instant feedback on your code.",
  },
  {
    num: "03",
    title: "Build your project",
    description:
      "Apply what you learned in real challenges and celebrate your streaks.",
  },
] as const;

export default function LandingPage() {
  const rootRef = useRef<HTMLDivElement>(null);

  const [reaction, setReaction] = useState<"up" | "down" | null>(null);
  const [activeSection, setActiveSection] = useState<SectionId>("top");
  const [typedPhrase, setTypedPhrase] = useState("AI teacher");
  const [isThinking, setIsThinking] = useState(false);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    // Lightweight IntersectionObserver only for active navbar link highlighting (zero scroll listeners)
    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              const id = entry.target.id as SectionId;
              if (
                id === "top" ||
                id === "features" ||
                id === "steps" ||
                id === "parents"
              ) {
                setActiveSection(id);
              }
            }
          }
        },
        { rootMargin: "-35% 0px -50% 0px", threshold: 0 },
      );

      for (const item of NAV_ITEMS) {
        const el = document.getElementById(item.id);
        if (el) observer.observe(el);
      }
    }

    // Keep only the lightweight "..." thinking dots -> typing animation on "AI teacher"
    const ctx = gsap.context(() => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const targetPhrase = "AI teacher";
        const typeProgress = { count: targetPhrase.length };
        const typeTl = gsap.timeline({ repeat: -1, delay: 1.0 });

        typeTl
          .call(() => {
            setIsThinking(true);
            setTypedPhrase(".");
          })
          .to({}, { duration: 0.28 })
          .call(() => setTypedPhrase(".."))
          .to({}, { duration: 0.28 })
          .call(() => setTypedPhrase("..."))
          .to({}, { duration: 0.32 })
          .call(() => {
            setIsThinking(false);
            typeProgress.count = 0;
            setTypedPhrase("");
          })
          .to(typeProgress, {
            count: targetPhrase.length,
            duration: 0.85,
            ease: "none",
            onUpdate: () => {
              setTypedPhrase(targetPhrase.slice(0, Math.round(typeProgress.count)));
            },
          })
          .to({}, { duration: 2.8 })
          .to(typeProgress, {
            count: 0,
            duration: 0.45,
            ease: "none",
            onUpdate: () => {
              setTypedPhrase(targetPhrase.slice(0, Math.round(typeProgress.count)));
            },
          });
      });
    }, root);

    return () => {
      observer?.disconnect();
      ctx.revert();
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className="min-h-screen w-full overflow-x-hidden bg-[#fff8ec] text-[#10292e]"
    >
      {/* Sticky Navigation Bar (solid background, native compositor smooth scrolling) */}
      <div className="sticky top-0 z-40 w-full border-b border-[#e9dfcb]/70 bg-[#fff8ec]">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
          <nav
            aria-label="Primary"
            className="flex flex-wrap items-center justify-between gap-4 py-4"
          >
            <a
              href="#top"
              onClick={() => setActiveSection("top")}
              className="inline-flex items-center gap-2.5 text-xl sm:text-2xl font-extrabold tracking-tight text-[#10292e]"
            >
              <MangoIcon size={34} />
              <span>ALMA Academy</span>
            </a>

            <div className="flex items-center gap-4 sm:gap-7 text-sm font-semibold text-[#10292e]">
              {NAV_ITEMS.map((item) => {
                const isActive = activeSection === item.id;
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    onClick={() => setActiveSection(item.id)}
                    aria-current={isActive ? "page" : undefined}
                    className={`hidden md:inline-block relative pb-1 transition-colors duration-200 hover:text-[#118a80] ${
                      isActive ? "text-[#10292e]" : "text-[#4d6468]"
                    }`}
                  >
                    {item.label}
                    <span
                      aria-hidden="true"
                      className={`absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#10292e] transition-transform duration-200 origin-left ${
                        isActive ? "scale-x-100" : "scale-x-0"
                      }`}
                    />
                  </a>
                );
              })}
              <Link
                href="/onboarding"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#10292e] px-4 py-2 text-xs sm:text-sm font-bold text-[#fff8ec] transition-colors hover:bg-[#193b42]"
              >
                Get started
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </nav>
        </div>
      </div>

      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        {/* Hero Section */}
        <header
          id="top"
          className="relative mt-2 scroll-mt-24 overflow-hidden rounded-[32px] sm:rounded-[48px] bg-[#ffefd2] px-5 pt-12 sm:px-10 sm:pt-16 text-center"
        >
          {/* Decorative arches */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            <div className="absolute right-[6%] bottom-[170px] hidden md:block h-[140px] w-[86px] rounded-t-full bg-[#ffa11f] opacity-90" />
            <div className="absolute left-[5%] bottom-[220px] hidden md:block h-[116px] w-[86px] rounded-t-full bg-[#118a80] opacity-90" />
            <div className="absolute left-[15%] bottom-[115px] hidden md:block h-[76px] w-[56px] rounded-t-full bg-[#f25c78] opacity-90" />
          </div>

          <div className="relative z-10 mx-auto max-w-3xl">
            <h1 className="text-4xl sm:text-6xl lg:text-[66px] font-extrabold leading-[1.12] tracking-tight text-[#10292e]">
              Learn to code with
              <br />
              an{" "}
              <span className="inline-block align-bottom">
                <em className="landing-underline not-italic text-[#118a80] whitespace-nowrap inline-flex items-baseline justify-center min-w-[8.8ch]">
                  <span className="sr-only">AI teacher</span>
                  <span
                    aria-hidden="true"
                    className={isThinking ? "tracking-widest opacity-80" : ""}
                  >
                    {typedPhrase || "\u00a0"}
                  </span>
                  <span
                    aria-hidden="true"
                    className="landing-blink ml-1 inline-block h-[0.82em] w-[3px] rounded-full bg-[#ffa11f] align-baseline"
                  />
                </em>
              </span>{" "}
              who gets you
            </h1>

            <p className="mx-auto mt-6 max-w-xl text-base sm:text-lg leading-relaxed text-[#4d6468]">
              Short, fun lessons that adapt to your level and pace, explained
              the way you learn best.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/onboarding"
                className="inline-flex items-center gap-2 rounded-full bg-[#10292e] px-7 py-3.5 text-base sm:text-lg font-bold text-[#fff8ec] shadow-sm transition-transform hover:-translate-y-0.5 hover:shadow-md"
              >
                Get started
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/welcome"
                className="inline-flex items-center rounded-full border-2 border-[#10292e]/20 bg-white px-6 py-3 text-sm sm:text-base font-bold text-[#10292e] transition-colors hover:border-[#10292e]"
              >
                I already have an account
              </Link>
            </div>
          </div>

          {/* Code snippets */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-[45%] right-[6%] z-10 hidden lg:block rounded-2xl bg-[#10292e] px-4 py-2.5 text-left font-mono text-xs text-[#ffd84a] shadow-lg"
          >
            <div>for i in range(3):</div>
            <div>
              &nbsp;&nbsp;print(&quot;ALMA&quot;)
              <span className="landing-blink ml-0.5 inline-block h-3.5 w-1.5 bg-current align-middle" />
            </div>
          </div>

          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-[57%] left-[6%] z-10 hidden lg:block rounded-2xl bg-[#10292e] px-4 py-2.5 font-mono text-xs text-[#7ccbf0] shadow-lg"
          >
            {"// bug fixed ✓"}
          </div>

          {/* Lesson Player Preview Card */}
          <div className="relative z-10 mx-auto mt-12 sm:mt-14 max-w-[740px]">
            <div className="flex flex-row-reverse items-center gap-4 sm:gap-6 rounded-t-[52px] sm:rounded-t-[96px] bg-white px-5 pt-6 pb-12 sm:px-10 sm:pt-7 sm:pb-16 shadow-[0_-10px_50px_rgba(17,138,128,0.16)]">
              <div className="hidden sm:flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  aria-label="Like lesson preview"
                  aria-pressed={reaction === "up"}
                  onClick={() => setReaction((r) => (r === "up" ? null : "up"))}
                  className={`flex h-10 w-10 items-center justify-center rounded-full border transition-transform hover:scale-110 ${
                    reaction === "up"
                      ? "border-[#118a80] bg-[#e6f5f2] text-[#118a80]"
                      : "border-[#e9dfcb] bg-[#fff8ec] text-[#4d6468]"
                  }`}
                >
                  <ThumbsUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Dislike lesson preview"
                  aria-pressed={reaction === "down"}
                  onClick={() =>
                    setReaction((r) => (r === "down" ? null : "down"))
                  }
                  className={`flex h-10 w-10 items-center justify-center rounded-full border transition-transform hover:scale-110 ${
                    reaction === "down"
                      ? "border-[#f25c78] bg-[#fff0f3] text-[#f25c78]"
                      : "border-[#e9dfcb] bg-[#fff8ec] text-[#4d6468]"
                  }`}
                >
                  <ThumbsDown className="h-4 w-4" />
                </button>
              </div>

              <div className="min-w-0 flex-1 text-left">
                <div className="truncate text-base sm:text-xl font-extrabold text-[#10292e]">
                  Today&apos;s lesson: Loops
                </div>
                <div className="my-2.5 h-2.5 overflow-hidden rounded-full bg-[#e9dfcb]">
                  <span className="landing-fill block h-full rounded-full bg-[#118a80]" />
                </div>
                <div className="flex items-center justify-between font-mono text-[11px] sm:text-xs font-medium text-[#4d6468]">
                  <span>3:01</span>
                  <span>ALMA · AI Teacher</span>
                </div>
              </div>

              <Link
                href="/onboarding"
                aria-label="Start interactive lesson intro"
                className="landing-pulse flex h-14 w-14 sm:h-[74px] sm:w-[74px] shrink-0 items-center justify-center rounded-full bg-[#118a80] transition-transform hover:scale-105"
              >
                <MangoIcon size={36} animated />
              </Link>
            </div>
          </div>
        </header>

        {/* Features Section */}
        <section id="features" className="scroll-mt-24 pt-20 pb-4">
          <h2 className="text-center text-3xl sm:text-[42px] font-extrabold tracking-tight text-[#10292e]">
            Why ALMA?
          </h2>
          <p className="mx-auto mt-3 mb-10 max-w-xl text-center text-sm sm:text-base text-[#4d6468]">
            Everything you need to start your coding journey, in one place.
          </p>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ title, description, iconBg, iconColor, Icon }) => (
              <article
                key={title}
                className="group rounded-[22px] border border-[#e9dfcb] bg-white p-7 transition-transform duration-200 hover:-translate-y-1.5 hover:shadow-md"
              >
                <div
                  className={`mb-5 flex h-[68px] w-[54px] items-end justify-center rounded-t-full pb-3 transition-transform duration-200 group-hover:-rotate-6 group-hover:scale-105 ${iconBg} ${iconColor}`}
                >
                  <Icon className="h-6 w-6" />
                </div>
                <h3 className="text-xl font-extrabold text-[#10292e]">
                  {title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#4d6468]">
                  {description}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* 3 Steps Section */}
        <section id="steps" className="scroll-mt-24 pt-20 pb-4">
          <h2 className="text-center text-3xl sm:text-[42px] font-extrabold tracking-tight text-[#10292e]">
            Start in 3 steps
          </h2>
          <p className="mx-auto mt-3 mb-10 max-w-xl text-center text-sm sm:text-base text-[#4d6468]">
            From your first line of code to your first project.
          </p>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {STEPS.map(({ num, title, description }) => (
              <article
                key={num}
                className="rounded-[22px] border border-[#e9dfcb] bg-white p-7 transition-transform duration-200 hover:-translate-y-1.5 hover:shadow-md"
              >
                <span className="mb-3 inline-block rounded-full bg-[#ffd84a] px-3 py-0.5 font-mono text-xs font-semibold text-[#10292e]">
                  {num}
                </span>
                <h3 className="text-xl font-extrabold text-[#10292e]">
                  {title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#4d6468]">
                  {description}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* Parents Section */}
        <section id="parents" className="scroll-mt-24 pt-20 pb-4 text-center">
          <div className="mx-auto max-w-2xl rounded-3xl border border-[#e9dfcb] bg-white px-6 py-10">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e6f5f2] px-3.5 py-1 text-xs font-extrabold text-[#118a80]">
              <ShieldCheck className="h-3.5 w-3.5" />
              For parents &amp; families
            </span>
            <h2 className="mt-4 text-3xl sm:text-[40px] font-extrabold tracking-tight text-[#10292e]">
              Parents stay in the picture
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm sm:text-base leading-relaxed text-[#4d6468]">
              Follow your child&apos;s progress, achievements, and study time
              from a dedicated parent account.
            </p>
          </div>
        </section>

        {/* Bottom CTA */}
        <section
          id="join"
          className="relative mt-20 mb-10 scroll-mt-24 overflow-hidden rounded-[36px] sm:rounded-[48px] bg-[#10292e] px-6 py-16 text-center text-[#fff8ec]"
        >
          <div className="relative z-10 mx-auto max-w-xl">
            <h2 className="text-3xl sm:text-[44px] font-extrabold tracking-tight text-[#fff8ec]">
              Ready to start?
            </h2>
            <p className="mt-3 mb-7 text-sm sm:text-base text-[#c9d7d8]">
              Join ALMA Academy today and take your first lesson for free.
            </p>
            <Link
              href="/onboarding"
              className="inline-flex items-center gap-2 rounded-full bg-[#ffa11f] px-8 py-3.5 text-base sm:text-lg font-extrabold text-[#10292e] shadow-sm transition-transform hover:-translate-y-0.5 hover:shadow-md"
            >
              Get started
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </section>

        <footer className="py-6 pb-10 text-center text-xs sm:text-sm text-[#4d6468]">
          © 2026 ALMA Academy — Learn, try, create.
        </footer>
      </div>
    </div>
  );
}
