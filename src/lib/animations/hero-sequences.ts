import gsap from "gsap";
import type { Variants } from "framer-motion";

export type HeroScene = 1 | 2;

export const SCENE_DURATIONS = {
  scene1DurationMs: 5600,
} as const;

export const sceneTransitionVariants: Variants = {
  initial: {
    opacity: 0,
    scale: 0.985,
  },
  animate: {
    opacity: 1,
    scale: 1,
    transition: {
      duration: 0.85,
      ease: [0.22, 1, 0.36, 1],
    },
  },
  exit: {
    opacity: 0,
    scale: 1.015,
    transition: {
      duration: 0.7,
      ease: [0.22, 1, 0.36, 1],
    },
  },
};

export const reducedSceneVariants: Variants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.25 } },
  exit: { opacity: 0, transition: { duration: 0.25 } },
};

export const heroLeftStagger: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.08,
      delayChildren: 0.04,
    },
  },
};

export const heroLeftItem: Variants = {
  hidden: { opacity: 0, y: 14 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.55,
      ease: [0.22, 1, 0.36, 1],
    },
  },
};

export interface CinematicBoardingElements {
  root: SVGSVGElement;
  environment: SVGGElement;
  towerBeacon: SVGCircleElement;
  passenger: SVGGElement;
  legFront: SVGGElement;
  legBack: SVGGElement;
  armFront: SVGGElement;
  armBack: SVGGElement;
  luggage: SVGGElement;
  stairs: SVGGElement;
  cabinDoor: SVGRectElement;
  airplane: SVGGElement;
  landingGear: SVGGElement;
  groundShadow: SVGEllipseElement;
  contrails: SVGPathElement[];
  atmosphericFlash: SVGEllipseElement;
}

/**
 * Orchestrates Scene 1 (0s - 5.6s):
 * 0.0s - 0.6s: Airport environment fades in.
 * 0.3s - 1.75s: Passenger enters from left with proper articulated walking cycle toward stairs.
 * 1.75s - 2.65s: Passenger climbs boarding stairs and enters aircraft cabin.
 * 2.65s - 3.15s: Cabin door seals and boarding stairs retract & disappear.
 * 3.10s - 3.85s: Aircraft taxis forward along the runway.
 * 3.85s - 5.45s: Aircraft pitches up, landing gear retracts, and accelerates diagonally upper-right with contrails.
 */
export function createBoardingTakeoffTimeline(
  elements: CinematicBoardingElements,
  reducedMotion: boolean
): gsap.Context {
  return gsap.context(() => {
    const {
      environment,
      towerBeacon,
      passenger,
      legFront,
      legBack,
      armFront,
      armBack,
      luggage,
      stairs,
      cabinDoor,
      airplane,
      landingGear,
      groundShadow,
      contrails,
      atmosphericFlash,
    } = elements;

    if (reducedMotion) {
      gsap.set(environment, { opacity: 1 });
      gsap.set(passenger, { opacity: 0 });
      gsap.set(stairs, { opacity: 0 });
      gsap.set(landingGear, { opacity: 0 });
      gsap.set(groundShadow, { opacity: 0.15, scaleX: 0.6, x: 110 });
      gsap.set(airplane, {
        x: 115,
        y: -85,
        rotation: -17,
        transformOrigin: "52% 62%",
      });
      contrails.forEach((trail) => {
        const len = trail.getTotalLength();
        gsap.set(trail, {
          strokeDasharray: `${len}`,
          strokeDashoffset: 0,
          opacity: 0.65,
        });
      });
      return;
    }

    // Initialize contrails
    contrails.forEach((trail) => {
      const length = trail.getTotalLength();
      gsap.set(trail, {
        strokeDasharray: `${length}`,
        strokeDashoffset: length,
        opacity: 0,
      });
    });

    gsap.set(environment, { opacity: 0, y: 8 });
    gsap.set(passenger, { x: -45, y: 0, opacity: 0 });
    gsap.set(stairs, { opacity: 1, x: 0, y: 0 });
    gsap.set(airplane, { x: 0, y: 0, rotation: 0, transformOrigin: "54% 64%" });
    gsap.set(landingGear, { opacity: 1, y: 0 });
    gsap.set(groundShadow, { opacity: 0.55, scaleX: 1, x: 0, transformOrigin: "center" });
    gsap.set(atmosphericFlash, { opacity: 0, scale: 0.85, transformOrigin: "center" });

    // Subtle control tower beacon pulse
    gsap.to(towerBeacon, {
      opacity: 0.2,
      scale: 1.5,
      transformOrigin: "center",
      duration: 0.9,
      repeat: -1,
      yoyo: true,
      ease: "sine.inOut",
    });

    const tl = gsap.timeline({ defaults: { ease: "power2.inOut" } });

    // 1. Airport environment appears (0.0s -> 0.6s)
    tl.to(
      environment,
      {
        opacity: 1,
        y: 0,
        duration: 0.65,
        ease: "power2.out",
      },
      0
    );

    // 2. Passenger enters from left (0.25s -> 0.55s)
    tl.to(
      passenger,
      {
        opacity: 1,
        duration: 0.35,
        ease: "power1.out",
      },
      0.25
    );

    // Proper articulated walking cycle (leg + arm counter-swing + subtle stride bob)
    const strideDuration = 0.24;
    const walkCycle = gsap.timeline({ repeat: 8, yoyo: true });
    walkCycle
      .to(
        legFront,
        { rotation: 22, transformOrigin: "0px 0px", duration: strideDuration, ease: "sine.inOut" },
        0
      )
      .to(
        legBack,
        { rotation: -22, transformOrigin: "0px 0px", duration: strideDuration, ease: "sine.inOut" },
        0
      )
      .to(
        armFront,
        { rotation: -16, transformOrigin: "0px 0px", duration: strideDuration, ease: "sine.inOut" },
        0
      )
      .to(
        armBack,
        { rotation: 14, transformOrigin: "0px 0px", duration: strideDuration, ease: "sine.inOut" },
        0
      )
      .to(
        luggage,
        { rotation: 4, transformOrigin: "bottom center", duration: strideDuration, ease: "sine.inOut" },
        0
      );

    // 3. Passenger walks along tarmac toward boarding stairs (0.25s -> 1.75s)
    tl.to(
      passenger,
      {
        x: 112,
        duration: 1.5,
        ease: "power1.inOut",
      },
      0.25
    );

    // 4. Passenger climbs boarding stairs step-by-step and enters cabin (1.75s -> 2.65s)
    tl.to(
      passenger,
      {
        x: 174,
        y: -58,
        duration: 0.78,
        ease: "power1.inOut",
      },
      1.75
    );
    tl.to(
      passenger,
      {
        opacity: 0,
        scale: 0.86,
        duration: 0.24,
        ease: "power2.in",
      },
      2.42
    );

    tl.add(() => {
      walkCycle.kill();
    }, 2.6);

    // 5. Cabin door seals & boarding stairs disappear (2.65s -> 3.15s)
    tl.to(
      cabinDoor,
      {
        fill: "#1E293B",
        stroke: "rgba(148, 163, 184, 0.45)",
        duration: 0.28,
      },
      2.65
    );
    tl.to(
      stairs,
      {
        opacity: 0,
        x: -24,
        y: 8,
        duration: 0.48,
        ease: "power2.in",
      },
      2.68
    );

    // 6. Aircraft begins taxiing forward (3.10s -> 3.85s)
    tl.to(
      airplane,
      {
        x: 42,
        duration: 0.75,
        ease: "power1.in",
      },
      3.1
    );
    tl.to(
      groundShadow,
      {
        x: 42,
        duration: 0.75,
        ease: "power1.in",
      },
      3.1
    );

    // 7. Aircraft pitches up, retracts gear, and accelerates diagonally upper-right (3.85s -> 5.45s)
    tl.to(
      airplane,
      {
        rotation: -18,
        duration: 0.5,
        ease: "power2.out",
      },
      3.82
    );
    tl.to(
      landingGear,
      {
        opacity: 0,
        y: -10,
        duration: 0.35,
        ease: "power2.in",
      },
      4.05
    );
    tl.to(
      airplane,
      {
        x: 280,
        y: -195,
        rotation: -23,
        scale: 0.78,
        opacity: 0.92,
        duration: 1.55,
        ease: "power2.in",
      },
      3.92
    );
    tl.to(
      groundShadow,
      {
        x: 200,
        scaleX: 0.45,
        opacity: 0,
        duration: 0.9,
        ease: "power2.out",
      },
      3.92
    );

    // 8. Smooth aerodynamic contrails & atmospheric departure glow (3.95s -> 5.4s)
    contrails.forEach((trail, idx) => {
      tl.to(
        trail,
        {
          opacity: idx === 0 ? 0.75 : 0.42,
          strokeDashoffset: 0,
          duration: 1.25,
          ease: "power2.out",
        },
        3.95 + idx * 0.08
      );
    });

    tl.to(
      atmosphericFlash,
      {
        opacity: 0.35,
        scale: 1.15,
        duration: 1.1,
        ease: "power2.out",
      },
      4.15
    );
  }, elements.root);
}
