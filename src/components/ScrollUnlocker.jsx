import { useEffect } from "react";
import { useRouterState } from "@tanstack/react-router";

// A dialog can disappear without being closed first (its record is deleted, the
// page navigates, or the tab is suspended mid-open). Safari then keeps the body
// locked or its pointer events switched off, which feels like the page freezing.
// This puts the page back after every route change and whenever the tab returns.
function unlockPage() {
  if (document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')) return;
  const body = document.body;
  if (body.style.pointerEvents) body.style.pointerEvents = "";
  if (body.style.overflow === "hidden") body.style.overflow = "";
  if (body.style.paddingRight) body.style.paddingRight = "";
  if (body.hasAttribute("data-scroll-locked")) body.removeAttribute("data-scroll-locked");
  if (document.documentElement.style.overflow === "hidden") document.documentElement.style.overflow = "";
}

export default function ScrollUnlocker() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  useEffect(() => {
    unlockPage();
    // Once more after the dialog's close animation has finished.
    const timer = setTimeout(unlockPage, 350);
    return () => clearTimeout(timer);
  }, [pathname]);

  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState !== "hidden") unlockPage();
    };
    window.addEventListener("focus", onReturn);
    window.addEventListener("pageshow", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("pageshow", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, []);

  return null;
}