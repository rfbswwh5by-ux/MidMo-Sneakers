import LockScreen from "@/components/access/LockScreen";
import { useAccess } from "@/lib/access";

export default function AccessGate({ children }) {
  const { person, checking } = useAccess();

  if (checking) {
    return (
      <div className="grid min-h-[100dvh] place-items-center bg-muted/30">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!person) return <LockScreen />;

  return children;
}