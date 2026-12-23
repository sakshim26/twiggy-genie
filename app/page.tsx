import { Sparkles } from "lucide-react";

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-orange-50 px-6 text-center text-stone-900">
      <div className="mb-6 rounded-2xl bg-orange-500 p-4 text-white">
        <Sparkles size={40} />
      </div>

      <h1 className="text-5xl font-bold tracking-tight">
        Twiggy <span className="text-orange-500">Genie</span>
      </h1>

      <p className="mt-4 max-w-lg text-lg text-stone-600">
        Your food, your preferences, your personal AI.
      </p>
    </main>
  );
}
