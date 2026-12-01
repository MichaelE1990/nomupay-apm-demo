"use client";

import clsx from "clsx";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { ErrorNote } from "@/components/builder";
import {
  CodeWindow,
  NewWindowIcon,
  RefreshIcon,
  SendButton,
  SplitButton,
  UrlLabel,
} from "@/components/CodeWindow";
import { Col, Note, Row } from "@/components/content";
import { Heading } from "@/components/Heading";
import { OpenBankingTransactionFlow } from "@/components/OpenBankingTransactionFlow";
import { PayByBankCheckout } from "@/components/PayByBankCheckout";
import { PayByBankOptions } from "@/components/PayByBankOptions";
import {
  ConfirmationChart,
  JourneySteps,
  PAY_BY_BANK_JOURNEY,
} from "@/components/openBanking";
import { RequestProperties } from "@/components/params";
import {
  Banner,
  PlaygroundShell,
  Row as PgRow,
  Section,
  Stepper,
  TextField,
} from "@/components/Playground";
import { StepLink, StepNote, resultText } from "@/components/S2SFlow";
import { useSyncSections } from "@/components/SectionProvider";
import { SelectMenu } from "@/components/select";
import { postJson, usePersistentState } from "@/lib/flowState";
import { highlightJs, highlightJson, requestCode } from "@/lib/highlight";
import {
  CONFIRMATION_TIMES,
  OB_COUNTRIES,
  OB_CURRENCIES,
  OB_STEPS,
  PARAMETERS_URL,
  PAY_BY_LINKS_URL,
  buildPaymentParams,
  currencyFor,
  defaultForm,
  missingPayment,
} from "@/lib/openBanking";
import {
  RETURN_MESSAGE,
  sendShopper,
  sendShopperToPopup,
} from "@/lib/redirect";
import { useConfig } from "@/lib/useConfig";

const KEY = "nomupayApmDemo.openBanking.v1";
const INITIAL = {
  integration: "api",
  form: defaultForm(),
  payment: null,
  result: null,
  returned: false,
};

// The gateway allows two status requests a minute for each payment
const STATUS_LIMIT = 2;
const STATUS_WINDOW_MS = 60000;
const THROTTLED_TEXT =
  "The gateway allows two status checks a minute for each payment.";

// Shown instead of the demo's own values: the request carries the real ones
const SHOPPER_RESULT_URL_SHOWN = "https://demo/paymentresult";
const ENTITY_SHOWN = "{entity_id}";

const STEPS = OB_STEPS;
const [, PAYMENT, REDIRECT, STATUS] = STEPS;

// True inside a payment popup (see the return page)
function isEmbedded() {
  return (
    typeof document !== "undefined" &&
    document.documentElement.hasAttribute("data-embedded")
  );
}


const MODEL = { id: "payment-workflow", title: "Payment workflow" };
const START = { id: "integrate-pay-by-bank", title: "Integrate Pay by Bank" };

function OpenBankingPlayground({
  open,
  onClose,
  form,
  setForm,
  missing,
  onReset,
}) {
  let set = (patch) => setForm({ ...form, ...patch });
  return (
    <PlaygroundShell open={open} onClose={onClose} onReset={onReset}>
      <div className="px-5 py-4">
        <Banner>
          Requests go to our test environment and its sandbox banks.
        </Banner>
      </div>
      <Section
        id="pg-payment"
        title="Payment"
        description="What the shopper pays."
      >
        <PgRow label="Amount" htmlFor="pg-amount">
          <Stepper
            id="pg-amount"
            value={form.amount}
            onChange={(amount) => set({ amount })}
          />
        </PgRow>
        <PgRow label="Currency" htmlFor="pg-currency">
          <SelectMenu
            id="pg-currency"
            options={OB_CURRENCIES.map((c) => ({ value: c, label: c }))}
            value={form.currency}
            onChange={(currency) => set({ currency })}
          />
        </PgRow>
        <PgRow
          label="Merchant transaction ID"
          htmlFor="pg-mtid"
          hint="Optional"
        >
          <TextField
            id="pg-mtid"
            value={form.merchantTransactionId}
            placeholder="Not sent if empty"
            onChange={(merchantTransactionId) => set({ merchantTransactionId })}
          />
        </PgRow>
      </Section>
      <Section
        id="pg-bank"
        title="Shopper’s bank"
        description="The shopper’s bank list opens on this country. Choosing a country sets its currency."
      >
        <PgRow label="Country" htmlFor="pg-country" hint="bankAccount.country">
          <SelectMenu
            id="pg-country"
            options={OB_COUNTRIES.map((c) => ({
              value: c.code,
              label: c.name,
              meta: c.code,
              description: c.currency,
            }))}
            value={form.country}
            onChange={(country) =>
              set({ country, currency: currencyFor(country) })
            }
          />
        </PgRow>
        {missing.length > 0 && (
          <Banner tone="amber">Fill in: {missing.join(", ")}</Banner>
        )}
      </Section>
    </PlaygroundShell>
  );
}

// sections: the article's chapters before Payment workflow. setup and setupSection: the chapter that
// sits between Payment workflow and Integrate Pay by Bank (Getting started), rendered by the article
// Step 3's code box: the redirect object from step 2's response, or its shape before then
function redirectObject(redirect) {
  let value = redirect
    ? {
        url: redirect.url,
        method:
          redirect.method || (redirect.parameters?.length ? "POST" : "GET"),
        parameters: redirect.parameters || [],
      }
    : { url: "https://…", method: "GET", parameters: [] };
  return `// Redirect object from the initial payment request\nconst redirect = ${JSON.stringify(value, null, 2)}`;
}

export function OpenBankingFlow({
  mode = "start",
  sections = [],
  setup = null,
  setupSection = null,
  after = [],
}) {
  let config = useConfig();
  let search = useSearchParams();
  let [state, setState, ready] = usePersistentState(KEY, INITIAL);
  let [busy, setBusy] = useState("");
  let [error, setError] = useState({});
  let [playground, setPlayground] = useState(false);
  let autoScrolled = useRef(false);

  // The API steps stay hidden until the merchant picks the API card or follows a link to a step,
  // or the shopper comes back from their bank
  let [api, setApi] = useState(mode === "return");
  let [scrollTo, setScrollTo] = useState("");
  useEffect(() => {
    function fromHash() {
      let id = window.location.hash.slice(1);
      if (STEPS.some((x) => x.id === id)) {
        setApi(true);
        setScrollTo(id);
      }
    }
    // Next.js links change the hash without a hashchange event, so catch clicks on links to a step
    // too (the diagram's numbered requests)
    function onClick(e) {
      let link = e.target.closest?.("a[href*='#']");
      let id = link && new URL(link.href, window.location.href).hash.slice(1);
      if (id && STEPS.some((x) => x.id === id)) {
        setApi(true);
        setScrollTo(id);
      }
    }
    fromHash();
    window.addEventListener("hashchange", fromHash);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("hashchange", fromHash);
      document.removeEventListener("click", onClick, true);
    };
  }, []);
  useEffect(() => {
    if (!api || !scrollTo) return;
    let frame = requestAnimationFrame(() => {
      document
        .getElementById(scrollTo)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
      setScrollTo("");
    });
    return () => cancelAnimationFrame(frame);
  }, [api, scrollTo]);
  let showSteps = () => {
    setApi(true);
    setScrollTo(STEPS[0].id);
  };
  // The sidebar lists the chapters only: the steps are part of Integrate Pay by Bank
  useSyncSections([
    ...sections,
    MODEL,
    ...(setupSection ? [setupSection] : []),
    START,
    ...after,
  ]);

  let form = { ...INITIAL.form, ...state.form };
  let setForm = (f) => setState((s) => ({ ...s, form: f }));
  let missing = useMemo(() => missingPayment(form), [form]);
  let params = buildPaymentParams(form, {
    entityId: ENTITY_SHOWN,
    shopperResultUrl: SHOPPER_RESULT_URL_SHOWN,
  });

  let payment = state.payment;
  let paymentId = payment?.response?.id;
  let redirect = payment?.response?.redirect;
  let returnId =
    search.get("id") ||
    search.get("resourcePath")?.match(/\/v1\/payments\/(\w+)/)?.[1];
  let statusId = (mode === "return" && returnId) || paymentId;
  let canSend = Boolean(
    config && config.configured && config.environment === "TEST",
  );
  let authFailed = /^800\.900\.30/.test(payment?.response?.result?.code || "");

  // Status requests per payment in the last minute, to stay inside the gateway's limit
  let statusCalls = useRef({});
  function statusWait(id) {
    let now = Date.now();
    let recent = (statusCalls.current[id] || []).filter(
      (t) => now - t < STATUS_WINDOW_MS,
    );
    statusCalls.current[id] = recent;
    return recent.length < STATUS_LIMIT
      ? 0
      : recent[0] + STATUS_WINDOW_MS - now + 250;
  }

  async function checkStatus() {
    if (!statusId) return;
    let ms = statusWait(statusId);
    if (ms > 0) {
      setError({
        status: `${THROTTLED_TEXT} Try again in ${Math.ceil(ms / 1000)} seconds.`,
      });
      return;
    }
    setBusy("status");
    setError({});
    try {
      statusCalls.current[statusId] = [
        ...(statusCalls.current[statusId] || []),
        Date.now(),
      ];
      let data = await postJson("/api/open-banking/status", { id: statusId });
      if (data.status === "throttled")
        setError({
          status: `${THROTTLED_TEXT} Wait a moment and check again.`,
        });
      else setState((s) => ({ ...s, result: data }));
    } catch (e) {
      setError({ status: e.message });
    } finally {
      setBusy("");
    }
  }

  async function sendPayment() {
    setBusy("payment");
    setError({});
    try {
      let data = await postJson("/api/open-banking/payments", form);
      setState((s) => ({ ...s, payment: data, result: null, returned: false }));
    } catch (e) {
      setError({ payment: e.message });
    } finally {
      setBusy("");
    }
  }

  function openWindow() {
    if (!sendShopperToPopup(redirect))
      setError({
        redirect:
          "The browser blocked the new window. Allow pop-ups for this site, or redirect this page.",
      });
  }

  // Back on the return page after a full-page redirect: show step 2
  useEffect(() => {
    if (
      mode !== "return" ||
      autoScrolled.current ||
      !ready ||
      !returnId ||
      isEmbedded()
    )
      return;
    autoScrolled.current = true;
    setTimeout(
      () =>
        document
          .getElementById(REDIRECT.id)
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      350,
    );
  }, [mode, returnId, ready]);

  // The return page in the popup tells this page when the shopper is back
  let latest = useRef({});
  latest.current = { paymentId };
  useEffect(() => {
    let allowed = [window.location.origin];
    try {
      if (config?.returnBase) allowed.push(new URL(config.returnBase).origin);
    } catch {}
    function onMessage(e) {
      if (!allowed.includes(e.origin) || e.data?.type !== RETURN_MESSAGE)
        return;
      if (
        latest.current.paymentId &&
        e.data.id &&
        e.data.id !== latest.current.paymentId
      )
        return;
      setState((s) => ({ ...s, returned: true }));
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [config, setState]);

  let base = `https://${config?.apiHost || "eu-test.oppwa.com"}`;
  let paymentVariants = requestCode({ url: `${base}/v1/payments`, params });
  let statusVariants = requestCode({
    method: "GET",
    url: `${base}/v1/payments/${statusId || "{id}"}`,
    params: [["entityId", ENTITY_SHOWN]],
  });
  let snippet = redirectObject(redirect);
  let back = state.returned || (mode === "return" && Boolean(returnId));

  let link = (text = "Playground") => (
    <button
      type="button"
      onClick={() => setPlayground(true)}
      className="font-semibold text-emerald-600 hover:text-emerald-500 dark:text-emerald-400 dark:hover:text-emerald-300"
    >
      {text}
    </button>
  );
  let sendHint =
    config && !canSend ? (
      <span className="text-xs text-zinc-400">
        {config.environment !== "TEST"
          ? "This guide only runs against the test system."
          : "The demo’s access token isn’t set on this server."}
      </span>
    ) : null;

  let status = state.result?.status;
  let pendingForBank = state.result?.response?.result?.code === "000.200.001";

  return (
    <>
      {/* Payment workflow: what happens, beside the shopper's steps, then the requests behind it */}
      <Heading level={2} id={MODEL.id}>
        {MODEL.title}
      </Heading>
      <p>
        Pay by Bank is an account-to-account payment. The shopper pays straight
        from their bank account to yours, with no card involved, and their bank
        confirms each payment.
      </p>
      <JourneySteps steps={PAY_BY_BANK_JOURNEY} />
      <p>
        The diagram below shows the API model for Pay by Bank, with each request
        linked to its step.
      </p>
      <OpenBankingTransactionFlow />

      {setup}

      <Heading level={2} id={START.id}>
        {START.title}
      </Heading>
      <p>
        Start integrating by choosing how you’ll take Pay by Bank payments.
      </p>
      <PayByBankOptions onApi={showSteps} apiShown={api} />

      {api && <PayByBankCheckout />}

      {api && (
        <>

          {/* 1. The payment */}
          <Heading level={3} id={PAYMENT.id} step={PAYMENT.step}>
            {PAYMENT.title}
          </Heading>
          <Row>
            <Col>
              <p>
                Send the payment from your server with the Pay by Bank brand,{" "}
                <code>ACI_INSTANTPAY</code>. It comes back pending, with the
                redirect details you’ll need in step {REDIRECT.step}.
              </p>
              <p>
                Try it on our test environment from this page. Use the {link()}{" "}
                to view and include the required and optional parameters, and
                see our{" "}
                <a href={PARAMETERS_URL} target="_blank" rel="noreferrer">
                  parameter reference
                </a>{" "}
                for the full list.
              </p>
              <h4>Properties</h4>
              <RequestProperties
                method="POST"
                path="/v1/payments"
                base={base}
              />
            </Col>
            <Col sticky>
              <CodeWindow
                title="Request"
                tag="POST"
                label={<UrlLabel base={base} path="/v1/payments" />}
                variants={paymentVariants}
                lineNumbers
                onPlayground={() => setPlayground(true)}
                footer={
                  <div className="flex flex-wrap items-center gap-3">
                    <SendButton
                      onClick={sendPayment}
                      disabled={
                        !canSend || missing.length > 0 || busy === "payment"
                      }
                    >
                      {busy === "payment" ? "Sending…" : "Send request"}
                    </SendButton>
                    {sendHint}
                    {payment && (
                      <button
                        type="button"
                        onClick={() => {
                          setState((s) => ({
                            ...s,
                            payment: null,
                            result: null,
                            returned: false,
                          }));
                          setError({});
                        }}
                        className="ml-auto text-xs font-medium text-zinc-400 transition hover:text-white"
                      >
                        Start over
                      </button>
                    )}
                  </div>
                }
              />
              <ErrorNote message={error.payment} />
              <CodeWindow
                title="Response"
                code={payment ? JSON.stringify(payment.response, null, 2) : ""}
                html={payment ? highlightJson(payment.response) : ""}
                empty="Response Details"
              />
              {payment &&
                (authFailed ? (
                  <StepNote status="failed" title="Not authorised.">
                    The demo’s entity or access token can’t use the Open
                    Banking channel. Check the entity has it, or set
                    OPEN_BANKING_ENTITY_ID and OPEN_BANKING_ACCESS_TOKEN on the
                    server.
                  </StepNote>
                ) : payment.status === "pending" && redirect ? (
                  <StepNote status="pending" title="Pending.">
                    Continue to <StepLink step={REDIRECT} /> to send the shopper
                    to their bank.
                  </StepNote>
                ) : payment.status === "pending" ? (
                  <StepNote
                    status="pending"
                    title="Pending, without a redirect."
                  >
                    Check the status in <StepLink step={STATUS} />, or send the
                    payment again.
                  </StepNote>
                ) : (
                  <StepNote status="failed" title="Rejected.">
                    {resultText(payment)}
                    {/^900\.100\.2/.test(
                      payment.response?.result?.code || "",
                    ) &&
                      " The connection to the sandbox banks failed. Send the payment again."}
                  </StepNote>
                ))}
            </Col>
          </Row>

          {/* 3. The shopper and their bank */}
          <Heading level={3} id={REDIRECT.id} step={REDIRECT.step}>
            {REDIRECT.title}
          </Heading>
          <Row>
            <Col>
              <p>
                Use the redirect details from step {PAYMENT.step} to open a new
                window for the shopper, where they choose their bank and confirm
                the payment.
              </p>
            </Col>
            <Col sticky>
              <CodeWindow
                title="JavaScript"
                label={`Redirect details from step ${PAYMENT.step}`}
                code={snippet}
                html={highlightJs(snippet)}
                footer={
                  <SplitButton
                    primary={{
                      label: "Open in new window",
                      icon: <NewWindowIcon className="size-3.5 flex-none" />,
                      onClick: openWindow,
                      disabled: !redirect,
                    }}
                    secondary={{
                      label: "Redirect this page",
                      onClick: () => sendShopper(redirect),
                      disabled: !redirect,
                    }}
                  />
                }
              />
              <ErrorNote message={error.redirect} />
              {back && (
                <StepNote status="success" title="The shopper is back.">
                  Continue to <StepLink step={STATUS} /> to get the payment
                  status.
                </StepNote>
              )}
            </Col>
          </Row>

          {/* 3. Status, and what to do while it's pending */}
          <Heading level={3} id={STATUS.id} step={STATUS.step}>
            {STATUS.title}
          </Heading>
          <Row>
            <Col>
              <p>
                When the shopper is back on your site, get the payment’s status
                with its <code>id</code>. You can check each payment twice a
                minute.
              </p>
              <p>
                If it’s still pending, the bank hasn’t confirmed it yet, which
                can take up to 4 hours. Check again later or wait for the
                webhook, and let the shopper know you’ll email them once it’s
                confirmed, so they don’t pay twice.
              </p>
              <h4>Properties</h4>
              <RequestProperties
                method="GET"
                path="/v1/payments/{id}"
                base={base}
              />
              <div className="hidden xl:block">
                <ConfirmationChart
                  rows={CONFIRMATION_TIMES}
                  source="Source: Nomupay."
                />
              </div>
            </Col>
            <Col sticky>
              <CodeWindow
                title="Request"
                tag="GET"
                label={
                  <UrlLabel
                    base={base}
                    path="/v1/payments/"
                    id={statusId || ""}
                  />
                }
                variants={statusVariants}
                lineNumbers
                footer={
                  <div className="flex flex-wrap items-center gap-3">
                    <SplitButton
                      primary={{
                        label: busy === "status" ? "Sending…" : "Send request",
                        onClick: checkStatus,
                        disabled: !statusId || busy === "status" || !canSend,
                      }}
                      secondary={{
                        label: "Check status",
                        icon: (
                          <RefreshIcon
                            className={clsx(
                              "size-3.5 flex-none",
                              busy === "status" && "animate-spin",
                            )}
                          />
                        ),
                        onClick: checkStatus,
                        disabled:
                          !state.result || busy === "status" || !canSend,
                      }}
                    />
                    {sendHint}
                  </div>
                }
              />
              <ErrorNote message={error.status} />
              <CodeWindow
                title="Response"
                code={
                  state.result
                    ? JSON.stringify(state.result.response, null, 2)
                    : ""
                }
                html={state.result ? highlightJson(state.result.response) : ""}
                empty="Response Details"
              />
              {state.result &&
                (status === "success" ? (
                  <StepNote status="success" title="Approved.">
                    The bank confirmed the payment. Confirm the order.
                  </StepNote>
                ) : status === "pending" ? (
                  <StepNote status="pending" title="Still pending.">
                    {pendingForBank
                      ? "Waiting for the bank’s confirmation. Check again in a moment."
                      : "The shopper hasn’t finished with their bank yet, or the bank hasn’t confirmed. Check again in a moment."}
                  </StepNote>
                ) : (
                  <StepNote status="failed" title="Not approved.">
                    {resultText(state.result)}
                  </StepNote>
                ))}
              {!payment && mode !== "return" && (
                <Note className="mt-4">
                  Send the payment in step {PAYMENT.step} first.
                </Note>
              )}
            </Col>
          </Row>
          <div className="xl:hidden">
            <ConfirmationChart
              rows={CONFIRMATION_TIMES}
              source="Source: Nomupay."
            />
          </div>
        </>
      )}

      <OpenBankingPlayground
        open={playground}
        onClose={() => setPlayground(false)}
        form={form}
        setForm={setForm}
        missing={missing}
        onReset={() =>
          setState((s) => ({ ...INITIAL, integration: s.integration }))
        }
      />
    </>
  );
}
