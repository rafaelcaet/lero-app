"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, type ReactNode } from "react";
import {
  deleteUser,
  endUserSessions,
  grantCoins,
  renameUser,
  resetUserPassword,
  setUserBlocked,
  setUserRole,
  updateEarning,
  type AdminFormState,
} from "@/app/admin/actions";
import { ClockIcon, LerocoinIcon, SearchIcon, ShieldIcon, UsersIcon } from "@/components/icons";
import type { AdminActionRow, AdminUserList, AdminUserRow, EarningSettings } from "@/lib/admin/data";
import { LIMITS } from "@/shared/protocol";
import { describeEarning, EARNING_LIMITS } from "@/shared/shop";

type Action = (prev: AdminFormState, form: FormData) => Promise<AdminFormState>;

const INITIAL: AdminFormState = {};
const num = new Intl.NumberFormat("pt-BR");
// Fuso fixo: o servidor e o navegador formatam igual (sem diferença na hidratação).
const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

const formatDate = (ms: number | null) => (ms === null ? "—" : dateTime.format(ms));

function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return ms > 0 ? "< 1 min" : "—";
  const h = Math.floor(minutes / 60);
  return h > 0 ? `${num.format(h)} h ${minutes % 60} min` : `${minutes} min`;
}

const inputClass =
  "h-10 w-full min-w-0 rounded-lg border border-grape-700 bg-grape-950/60 px-3 text-sm text-white placeholder:text-grape-500 outline-none transition-colors focus:border-aqua-400 focus:ring-2 focus:ring-aqua-400/30";

const buttonBase =
  "h-10 shrink-0 rounded-lg px-3.5 text-sm font-semibold outline-none transition-colors focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-40";
const buttonPrimary = `${buttonBase} bg-aqua-400 text-carbon hover:bg-aqua-300 focus-visible:ring-aqua-400/50`;
const buttonSecondary = `${buttonBase} border border-grape-600 bg-grape-800 text-grape-100 hover:bg-grape-700 focus-visible:ring-aqua-400/40`;
const buttonDanger = `${buttonBase} bg-red-500/90 text-white hover:bg-red-500 focus-visible:ring-red-400/50`;
const buttonGold = `${buttonBase} bg-amber-400 text-carbon hover:bg-amber-300 focus-visible:ring-amber-400/50`;

export function AdminPanel(props: {
  selfId: string;
  earning: EarningSettings;
  users: AdminUserList;
  query: string;
  actions: AdminActionRow[];
}) {
  const { users, actions } = props;
  const admins = users.users.filter((u) => u.role === "admin").length;
  const blocked = users.users.filter((u) => u.disabled).length;
  useRefreshWhilePending(actions);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <Card>
          <h1 className="font-display text-2xl font-semibold uppercase tracking-wide text-white">Painel do admin</h1>
          <p className="mt-1 text-sm text-grape-400">Lerocoins, contas e regras do escritório.</p>
          <dl className="mt-5 grid grid-cols-3 gap-2">
            <Stat label={props.query ? "Encontradas" : "Contas"} value={num.format(users.total)} />
            <Stat label="Admins" value={num.format(admins)} />
            <Stat label="Bloqueadas" value={num.format(blocked)} />
          </dl>
        </Card>
        <EarningCard earning={props.earning} />
      </div>

      <section aria-labelledby="users-title" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="users-title" className="flex items-center gap-2 font-display text-xl font-semibold uppercase tracking-wide text-white">
            <UsersIcon size={20} className="text-aqua-400" /> Usuários
          </h2>
          <form role="search" method="get" className="flex w-full gap-2 sm:w-auto">
            <label className="relative w-full sm:w-72">
              <span className="sr-only">Buscar por nome ou e-mail</span>
              <SearchIcon size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-grape-500" />
              <input name="q" type="search" defaultValue={props.query} placeholder="Buscar por nome ou e-mail" className={`${inputClass} pl-9`} />
            </label>
            <button type="submit" className={buttonSecondary}>
              Buscar
            </button>
          </form>
        </div>

        {users.users.length === 0 ? (
          <Card>
            <p className="text-center text-sm text-grape-400">
              {props.query ? `Nenhuma conta com “${props.query}”.` : "Nenhuma conta ainda."}
            </p>
          </Card>
        ) : (
          <ul className="flex flex-col gap-2">
            {users.users.map((user) => (
              <UserCard key={user.id} user={user} self={user.id === props.selfId} />
            ))}
          </ul>
        )}
        {users.total > users.users.length && (
          <p className="text-center text-xs text-grape-500">
            Mostrando {num.format(users.users.length)} de {num.format(users.total)}. Use a busca para achar as outras.
          </p>
        )}
      </section>

      <History actions={actions} />
    </div>
  );
}

/** Enquanto há ação na fila do servidor do jogo, recarrega os dados para mostrar o resultado. */
function useRefreshWhilePending(actions: AdminActionRow[]) {
  const router = useRouter();
  const pending = actions.some((a) => a.status === "pending" || a.status === "processing");
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => router.refresh(), 2500);
    return () => clearTimeout(timer);
  }, [pending, actions, router]);
}

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-[20px] border border-white/10 bg-grape-900 p-5 shadow-lg ${className}`}>{children}</div>;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-grape-800 bg-grape-950/50 px-3 py-2.5">
      <dt className="text-xs text-grape-400">{label}</dt>
      <dd className="font-display text-2xl font-semibold tabular-nums text-white">{value}</dd>
    </div>
  );
}

function Feedback({ state }: { state: AdminFormState }) {
  if (state.error) {
    return (
      <p key={state.at} role="alert" className="text-xs font-semibold text-red-300">
        {state.error}
      </p>
    );
  }
  if (state.ok) {
    return (
      <p key={state.at} role="status" className="text-xs font-semibold text-aqua-300">
        {state.ok}
      </p>
    );
  }
  return null;
}

// --- ganho por tempo ---------------------------------------------------------

function EarningCard({ earning }: { earning: EarningSettings }) {
  const [state, action, pending] = useActionState(updateEarning, INITIAL);
  const [coins, setCoins] = useState(String(earning.coins));
  const [seconds, setSeconds] = useState(String(earning.intervalMs / 1000));
  const c = Number(coins);
  const s = Number(seconds);
  const perHour = Number.isFinite(c) && Number.isFinite(s) && s > 0 ? Math.floor((3600 / s) * c) : null;

  return (
    <Card>
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold uppercase tracking-wide text-white">
        <ClockIcon size={18} className="text-amber-300" /> Ganho por tempo online
      </h2>
      <p className="mt-1 text-sm text-grape-400">
        Hoje: <strong className="text-amber-200">{describeEarning(earning)}</strong>
        {earning.updatedAt && <span className="text-grape-500"> · alterado em {formatDate(earning.updatedAt)}</span>}
      </p>
      <form action={action} className="mt-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex w-28 flex-col gap-1 text-xs font-semibold text-grape-300">
            Moedas
            <input
              name="coins"
              type="number"
              inputMode="numeric"
              min={0}
              max={EARNING_LIMITS.coinsMax}
              step={1}
              required
              value={coins}
              onChange={(e) => setCoins(e.target.value)}
              className={inputClass}
            />
          </label>
          <span className="pb-2.5 text-sm text-grape-400">a cada</span>
          <label className="flex w-32 flex-col gap-1 text-xs font-semibold text-grape-300">
            Segundos
            <input
              name="seconds"
              type="number"
              inputMode="numeric"
              min={EARNING_LIMITS.intervalMinMs / 1000}
              max={EARNING_LIMITS.intervalMaxMs / 1000}
              step={1}
              required
              value={seconds}
              onChange={(e) => setSeconds(e.target.value)}
              className={inputClass}
            />
          </label>
          <button type="submit" disabled={pending} className={buttonGold}>
            {pending ? "Salvando…" : "Salvar"}
          </button>
        </div>
        <p className="text-xs text-grape-500">
          {perHour === null ? "Preencha os dois campos." : `≈ ${num.format(perHour)} Lerocoins por hora online. 0 moedas desliga o ganho.`}
        </p>
        <Feedback state={state} />
      </form>
    </Card>
  );
}

// --- usuários -------------------------------------------------------------------

function Badge({ children, tone }: { children: ReactNode; tone: "aqua" | "red" | "grape" }) {
  const tones = {
    aqua: "border-aqua-500/40 bg-aqua-950/80 text-aqua-200",
    red: "border-red-400/40 bg-red-950/60 text-red-200",
    grape: "border-grape-600 bg-grape-800 text-grape-200",
  };
  return <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${tones[tone]}`}>{children}</span>;
}

function UserCard({ user, self }: { user: AdminUserRow; self: boolean }) {
  const [open, setOpen] = useState(false);
  const panelId = `user-${user.id}`;

  return (
    <li className={`rounded-2xl border bg-grape-900 ${user.disabled ? "border-red-400/30" : "border-white/10"}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
        <div className="flex min-w-0 flex-1 basis-60 items-center gap-3">
          <span
            aria-hidden
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full font-display text-lg font-semibold ${
              user.role === "admin" ? "bg-aqua-400 text-carbon" : "bg-grape-700 text-white"
            }`}
          >
            {user.name.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate font-semibold text-white">{user.name}</span>
              {self && <Badge tone="grape">Você</Badge>}
              {user.role === "admin" && <Badge tone="aqua">Admin</Badge>}
              {user.disabled && <Badge tone="red">Bloqueado</Badge>}
            </div>
            <p className="truncate text-sm text-grape-400">{user.email}</p>
          </div>
        </div>

        <dl className="grid grid-cols-3 gap-x-5 gap-y-1 text-sm max-sm:w-full">
          <div>
            <dt className="text-xs text-grape-500">Lerocoins</dt>
            <dd className="flex items-center gap-1 font-semibold tabular-nums text-amber-300">
              <LerocoinIcon size={14} /> {user.coins === null ? "—" : num.format(user.coins)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-grape-500">Tempo online</dt>
            <dd className="font-semibold tabular-nums text-grape-100">{formatDuration(user.totalOnlineMs)}</dd>
          </div>
          <div>
            <dt className="text-xs text-grape-500">Último login</dt>
            <dd className="whitespace-nowrap font-semibold tabular-nums text-grape-100">{formatDate(user.lastLoginAt)}</dd>
          </div>
        </dl>

        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
          className={`${open ? buttonPrimary : buttonSecondary} max-sm:w-full`}
        >
          {open ? "Fechar" : "Gerenciar"}
        </button>
      </div>

      {open && (
        <div id={panelId} className="grid grid-cols-1 gap-3 border-t border-grape-800 p-4 md:grid-cols-2">
          <CoinsForm user={user} />
          <AccessPanel user={user} self={self} />
          <RenameForm user={user} />
          <PasswordForm user={user} self={self} />
          <DeleteForm user={user} self={self} />
          <p className="self-end text-xs text-grape-500 md:text-right">
            Conta criada em {formatDate(user.createdAt)}
            {user.lastSeenAt !== null && ` · no escritório pela última vez em ${formatDate(user.lastSeenAt)}`}
          </p>
        </div>
      )}
    </li>
  );
}

function Panel({ title, children, danger = false }: { title: string; children: ReactNode; danger?: boolean }) {
  return (
    <fieldset className={`flex min-w-0 flex-col gap-2 rounded-xl border p-3 ${danger ? "border-red-400/30 bg-red-950/20" : "border-grape-800 bg-grape-950/40"}`}>
      <legend className={`px-1 text-xs font-bold uppercase tracking-wide ${danger ? "text-red-300" : "text-grape-300"}`}>{title}</legend>
      {children}
    </fieldset>
  );
}

/** Formulário de uma ação sobre a conta (manda o id junto). */
function UserForm({ user, action, children }: { user: AdminUserRow; action: Action; children: (pending: boolean) => ReactNode }) {
  const [state, formAction, pending] = useActionState(action, INITIAL);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="userId" value={user.id} />
      {children(pending)}
      <Feedback state={state} />
    </form>
  );
}

function CoinsForm({ user }: { user: AdminUserRow }) {
  return (
    <Panel title="Lerocoins">
      <UserForm user={user} action={grantCoins}>
        {(pending) => (
          <div className="flex gap-2">
            <label className="min-w-0 flex-1">
              <span className="sr-only">Quantidade de Lerocoins</span>
              <input name="amount" type="number" inputMode="numeric" min={1} step={1} required placeholder="Quantidade" className={inputClass} />
            </label>
            <button type="submit" name="mode" value="add" disabled={pending} className={buttonGold}>
              Adicionar
            </button>
            <button type="submit" name="mode" value="remove" disabled={pending} className={buttonSecondary}>
              Remover
            </button>
          </div>
        )}
      </UserForm>
    </Panel>
  );
}

function AccessPanel({ user, self }: { user: AdminUserRow; self: boolean }) {
  return (
    <Panel title="Permissões e login">
      <div className="flex flex-wrap gap-2">
        <UserForm user={user} action={setUserRole}>
          {(pending) => (
            <>
              <input type="hidden" name="role" value={user.role === "admin" ? "user" : "admin"} />
              <button
                type="submit"
                disabled={pending || self || (user.role === "admin" && user.envAdmin)}
                title={
                  self
                    ? "Você não pode mudar o seu próprio papel."
                    : user.envAdmin
                      ? "Admin permanente (conta padrão ou ADMIN_EMAILS)."
                      : undefined
                }
                className={`${buttonSecondary} flex items-center gap-1.5`}
              >
                <ShieldIcon size={15} /> {user.role === "admin" ? "Remover admin" : "Tornar admin"}
              </button>
            </>
          )}
        </UserForm>
        <UserForm user={user} action={setUserBlocked}>
          {(pending) => (
            <>
              <input type="hidden" name="blocked" value={user.disabled ? "0" : "1"} />
              <button type="submit" disabled={pending || self} className={user.disabled ? buttonPrimary : buttonSecondary}>
                {user.disabled ? "Desbloquear" : "Bloquear acesso"}
              </button>
            </>
          )}
        </UserForm>
        <UserForm user={user} action={endUserSessions}>
          {(pending) => (
            <button type="submit" disabled={pending || self} className={buttonSecondary} title="Desconecta e pede login de novo.">
              Encerrar sessões
            </button>
          )}
        </UserForm>
      </div>
      {user.envAdmin && <p className="text-xs text-grape-500">Admin permanente (conta padrão ou ADMIN_EMAILS).</p>}
    </Panel>
  );
}

function RenameForm({ user }: { user: AdminUserRow }) {
  return (
    <Panel title="Nome">
      <UserForm user={user} action={renameUser}>
        {(pending) => (
          <div className="flex gap-2">
            <label className="min-w-0 flex-1">
              <span className="sr-only">Novo nome</span>
              <input name="name" required maxLength={LIMITS.nameLength} defaultValue={user.name} className={inputClass} />
            </label>
            <button type="submit" disabled={pending} className={buttonSecondary}>
              Salvar
            </button>
          </div>
        )}
      </UserForm>
    </Panel>
  );
}

function PasswordForm({ user, self }: { user: AdminUserRow; self: boolean }) {
  return (
    <Panel title="Senha">
      <UserForm user={user} action={resetUserPassword}>
        {(pending) => (
          <>
            <div className="flex gap-2">
              <label className="min-w-0 flex-1">
                <span className="sr-only">Nova senha</span>
                <input
                  name="password"
                  type="text"
                  autoComplete="off"
                  minLength={8}
                  maxLength={128}
                  required
                  placeholder="Nova senha (mín. 8)"
                  className={inputClass}
                />
              </label>
              <button type="submit" disabled={pending} className={buttonSecondary}>
                Redefinir
              </button>
            </div>
            {!self && <p className="text-xs text-grape-500">A pessoa é desconectada e entra com a senha nova.</p>}
          </>
        )}
      </UserForm>
    </Panel>
  );
}

function DeleteForm({ user, self }: { user: AdminUserRow; self: boolean }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <Panel title="Excluir conta" danger>
      {!confirming ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-grape-400">Apaga a conta, as Lerocoins e os itens. Não dá para desfazer.</p>
          <button type="button" disabled={self} onClick={() => setConfirming(true)} className={buttonDanger}>
            Excluir…
          </button>
        </div>
      ) : (
        <UserForm user={user} action={deleteUser}>
          {(pending) => (
            <>
              <label className="flex flex-col gap-1 text-xs text-grape-300">
                Para confirmar, digite <strong className="select-all text-white">{user.email}</strong>
                <input name="confirm" type="text" autoComplete="off" required autoFocus className={inputClass} />
              </label>
              <div className="flex gap-2">
                <button type="submit" disabled={pending} className={buttonDanger}>
                  {pending ? "Excluindo…" : "Excluir de vez"}
                </button>
                <button type="button" onClick={() => setConfirming(false)} className={buttonSecondary}>
                  Cancelar
                </button>
              </div>
            </>
          )}
        </UserForm>
      )}
    </Panel>
  );
}

// --- histórico -------------------------------------------------------------------

function describeAction(a: AdminActionRow): string {
  switch (a.type) {
    case "grant-coins":
      return (a.amount ?? 0) >= 0 ? `+${num.format(a.amount ?? 0)} Lerocoins` : `−${num.format(-(a.amount ?? 0))} Lerocoins`;
    case "set-earning":
      return `Ganho por tempo: ${a.detail ?? "—"}`;
    case "set-role":
      return a.detail === "admin" ? "Tornou admin" : "Tirou admin";
    case "block":
      return "Bloqueou o acesso";
    case "unblock":
      return "Desbloqueou";
    case "end-sessions":
      return "Encerrou as sessões";
    case "reset-password":
      return "Redefiniu a senha";
    case "rename":
      return `Renomeou para “${a.detail ?? ""}”`;
    case "delete-user":
      return `Excluiu a conta${a.detail ? ` (${a.detail})` : ""}`;
  }
}

const STATUS = {
  pending: { label: "Na fila", className: "text-amber-300" },
  processing: { label: "Aplicando", className: "text-amber-300" },
  done: { label: "Feito", className: "text-aqua-300" },
  failed: { label: "Falhou", className: "text-red-300" },
} as const;

function History({ actions }: { actions: AdminActionRow[] }) {
  return (
    <section aria-labelledby="history-title" className="flex flex-col gap-3">
      <h2 id="history-title" className="font-display text-xl font-semibold uppercase tracking-wide text-white">
        Histórico
      </h2>
      <Card className="p-0">
        {actions.length === 0 ? (
          <p className="p-5 text-center text-sm text-grape-400">Nenhuma ação ainda.</p>
        ) : (
          <ul className="divide-y divide-grape-800">
            {actions.map((a) => {
              const status = STATUS[a.status];
              return (
                <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 py-3 text-sm">
                  <div className="min-w-0">
                    <span className="font-semibold text-white">{describeAction(a)}</span>
                    {a.targetName && <span className="text-grape-300"> · {a.targetName}</span>}
                    <span className="block text-xs text-grape-500">
                      por {a.actorName} em {formatDate(a.createdAt)}
                    </span>
                  </div>
                  <div className="text-right text-xs">
                    <span className={`font-bold uppercase tracking-wide ${status.className}`}>{status.label}</span>
                    {a.status === "done" && a.coinsAfter !== null && (
                      <span className="text-grape-400"> · saldo {num.format(a.coinsAfter)}</span>
                    )}
                    {a.error && <span className="block text-red-300/80">{a.error}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {actions.some((a) => a.status === "pending") && (
        <p className="text-xs text-grape-500">
          Ações “na fila” são aplicadas pelo servidor do jogo em poucos segundos. Se ficarem paradas, confira se ele está rodando.
        </p>
      )}
    </section>
  );
}
