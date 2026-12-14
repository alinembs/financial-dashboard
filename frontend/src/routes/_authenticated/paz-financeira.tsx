import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { PageShell } from "@/components/Header";
import { Sidebar } from "@/components/Sidebar";
import {
  FinancialPeaceForm,
  type FinancialPeacePatchKey,
  type FinancialPeacePatchPayload,
} from "@/components/financialPeace/FinancialPeaceForm";
import { FinancialPeaceDiagnostics } from "@/components/financialPeace/FinancialPeaceDiagnostics";
import type { FinancialPeaceView } from "@/types";

export const Route = createFileRoute("/_authenticated/paz-financeira")({
  ssr: false,
  component: FinancialPeacePage,
});

function FinancialPeacePage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const qc = useQueryClient();

  const peaceQ = useQuery({
    queryKey: ["financial-peace"],
    queryFn: async () => (await api.get<FinancialPeaceView>("/financial-peace")).data,
    staleTime: 0,
  });

  const saveMut = useMutation({
    mutationFn: async (payload: FinancialPeacePatchPayload) =>
      (await api.put<FinancialPeaceView>("/financial-peace", payload)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["financial-peace"] });
    },
  });

  function handleSave(payload: FinancialPeacePatchPayload) {
    saveMut.mutate(payload);
  }

  function handleUseSuggested(field: FinancialPeacePatchKey) {
    saveMut.mutate({ [field]: null });
  }

  function handleChangeReservaMeta(reservaMetaId: string | null) {
    saveMut.mutate({ reserva_meta_id: reservaMetaId });
  }

  return (
    <>
      <div className="sticky top-0 z-40 border-b-2 border-border-brut bg-bg-base px-4 py-3 md:px-6">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-display font-bold text-base md:text-xl uppercase tracking-tight shrink-0">
            Paz Financeira
          </h1>

          <button
            type="button"
            className="brut-btn-secondary text-xs"
            onClick={() => setMenuOpen(true)}
            aria-label="Abrir menu"
          >
            ☰
          </button>
        </div>
      </div>

      <PageShell>
        <p className="text-xs text-text-muted">
          Valores de referência, não são garantia nem recomendação de investimento.
        </p>

        {peaceQ.isLoading && !peaceQ.data ? (
          <div className="space-y-4">
            <div className="brut-skeleton h-64 w-full" />
            <div className="brut-skeleton h-40 w-full" />
          </div>
        ) : peaceQ.isError || !peaceQ.data ? (
          <section className="brut-card p-5">
            <p className="font-mono text-xs text-accent-red">
              Não foi possível carregar os dados da Paz Financeira.
            </p>
          </section>
        ) : (
          <>
            <FinancialPeaceForm
              view={peaceQ.data}
              isSaving={saveMut.isPending}
              error={saveMut.error}
              onSave={handleSave}
              onUseSuggested={handleUseSuggested}
              onChangeReservaMeta={handleChangeReservaMeta}
            />

            <FinancialPeaceDiagnostics resultado={peaceQ.data.resultado} />
          </>
        )}

        <footer className="pt-2 pb-4 text-xs text-text-muted">
          Método baseado em vídeo de Raffael do Vale.
        </footer>
      </PageShell>

      {menuOpen && (
        <div className="fixed inset-0 z-50">
          <div
            className="absolute inset-0 bg-black/60"
            onClick={() => setMenuOpen(false)}
            aria-hidden
          />
          <Sidebar />
        </div>
      )}
    </>
  );
}
