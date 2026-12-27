--
-- PostgreSQL database dump
--

\restrict LVpmIw6wlviR18G9X7evEavjDktDryo6fbDeloOaKv6TFwD7mQk2jYIMnzhvzch

-- Dumped from database version 16.16
-- Dumped by pg_dump version 16.16

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: account_flags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.account_flags (
    account_number text NOT NULL,
    alert_id text,
    reason text,
    flagged_at timestamp with time zone DEFAULT now() NOT NULL,
    released_at timestamp with time zone
);


--
-- Name: audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_log (
    id text NOT NULL,
    ts timestamp with time zone DEFAULT now() NOT NULL,
    actor_user_id text,
    actor_phone text,
    actor_role text DEFAULT 'system'::text NOT NULL,
    action text NOT NULL,
    subject text,
    outcome text DEFAULT 'ok'::text NOT NULL,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    ip text
);


--
-- Name: beneficiaries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.beneficiaries (
    id text NOT NULL,
    user_id text NOT NULL,
    name text NOT NULL,
    phone text,
    bank_id text NOT NULL,
    account_number text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: fraud_alerts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fraud_alerts (
    id text NOT NULL,
    account_number text NOT NULL,
    user_id text,
    rule text NOT NULL,
    distinct_recipients integer NOT NULL,
    window_seconds integer NOT NULL,
    transfer_id text,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    released_at timestamp with time zone,
    CONSTRAINT fraud_alerts_status_check CHECK ((status = ANY (ARRAY['open'::text, 'released'::text])))
);


--
-- Name: login_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.login_attempts (
    id text NOT NULL,
    phone text,
    ip text,
    outcome text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: otp_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.otp_codes (
    id text NOT NULL,
    phone text NOT NULL,
    purpose text DEFAULT 'signin'::text NOT NULL,
    code_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    attempts integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    user_id text
);


--
-- Name: reconciliation_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reconciliation_runs (
    id text NOT NULL,
    day date NOT NULL,
    ran_at timestamp with time zone DEFAULT now() NOT NULL,
    ran_by text,
    ran_by_phone text,
    balances boolean NOT NULL,
    report jsonb NOT NULL
);


--
-- Name: sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sessions (
    token text NOT NULL,
    user_id text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    user_agent text,
    ip text,
    last_seen_at timestamp with time zone
);


--
-- Name: transfers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.transfers (
    id text NOT NULL,
    reference text NOT NULL,
    user_id text NOT NULL,
    idempotency_key text,
    from_bank text NOT NULL,
    from_account text NOT NULL,
    from_name text DEFAULT ''::text NOT NULL,
    to_bank text NOT NULL,
    to_account text NOT NULL,
    to_name text NOT NULL,
    to_phone text,
    amount_minor bigint NOT NULL,
    currency text DEFAULT 'EGP'::text NOT NULL,
    note text,
    status text NOT NULL,
    failure_code text,
    failure_reason text,
    ipn_settlement_id text,
    latency_ms integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    settled_at timestamp with time zone,
    CONSTRAINT transfers_amount_minor_check CHECK ((amount_minor > 0)),
    CONSTRAINT transfers_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'settled'::text, 'refused'::text, 'failed'::text])))
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id text NOT NULL,
    phone text NOT NULL,
    full_name text NOT NULL,
    password_hash text NOT NULL,
    bank_id text,
    account_number text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    role text DEFAULT 'user'::text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    deleted_at timestamp with time zone,
    last_login_at timestamp with time zone,
    email text,
    email_verified boolean DEFAULT false NOT NULL,
    email_verified_at timestamp with time zone,
    failed_logins integer DEFAULT 0 NOT NULL,
    last_failed_login_at timestamp with time zone,
    locked_until timestamp with time zone,
    transfer_limit_minor bigint
);


--
-- Name: account_flags account_flags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.account_flags
    ADD CONSTRAINT account_flags_pkey PRIMARY KEY (account_number);


--
-- Name: audit_log audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);


--
-- Name: beneficiaries beneficiaries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.beneficiaries
    ADD CONSTRAINT beneficiaries_pkey PRIMARY KEY (id);


--
-- Name: beneficiaries beneficiaries_user_id_account_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.beneficiaries
    ADD CONSTRAINT beneficiaries_user_id_account_number_key UNIQUE (user_id, account_number);


--
-- Name: fraud_alerts fraud_alerts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fraud_alerts
    ADD CONSTRAINT fraud_alerts_pkey PRIMARY KEY (id);


--
-- Name: login_attempts login_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_attempts
    ADD CONSTRAINT login_attempts_pkey PRIMARY KEY (id);


--
-- Name: otp_codes otp_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.otp_codes
    ADD CONSTRAINT otp_codes_pkey PRIMARY KEY (id);


--
-- Name: reconciliation_runs reconciliation_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reconciliation_runs
    ADD CONSTRAINT reconciliation_runs_pkey PRIMARY KEY (id);


--
-- Name: sessions sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (token);


--
-- Name: transfers transfers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transfers
    ADD CONSTRAINT transfers_pkey PRIMARY KEY (id);


--
-- Name: transfers transfers_reference_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transfers
    ADD CONSTRAINT transfers_reference_key UNIQUE (reference);


--
-- Name: users users_account_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_account_number_key UNIQUE (account_number);


--
-- Name: users users_phone_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_phone_key UNIQUE (phone);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: audit_log_action_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_log_action_idx ON public.audit_log USING btree (action, ts DESC);


--
-- Name: audit_log_ts_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_log_ts_idx ON public.audit_log USING btree (ts DESC);


--
-- Name: fraud_alerts_account_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fraud_alerts_account_idx ON public.fraud_alerts USING btree (account_number, created_at DESC);


--
-- Name: login_attempts_ip_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX login_attempts_ip_idx ON public.login_attempts USING btree (ip, created_at DESC);


--
-- Name: login_attempts_phone_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX login_attempts_phone_idx ON public.login_attempts USING btree (phone, created_at DESC);


--
-- Name: otp_codes_phone_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX otp_codes_phone_idx ON public.otp_codes USING btree (phone, created_at DESC);


--
-- Name: reconciliation_runs_day_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reconciliation_runs_day_idx ON public.reconciliation_runs USING btree (day DESC, ran_at DESC);


--
-- Name: transfers_from_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX transfers_from_idx ON public.transfers USING btree (from_account, created_at DESC);


--
-- Name: transfers_idempotency_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX transfers_idempotency_idx ON public.transfers USING btree (user_id, idempotency_key) WHERE (idempotency_key IS NOT NULL);


--
-- Name: transfers_to_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX transfers_to_idx ON public.transfers USING btree (to_account, created_at DESC);


--
-- Name: users_email_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_email_unique ON public.users USING btree (lower(email)) WHERE (email IS NOT NULL);


--
-- Name: beneficiaries beneficiaries_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.beneficiaries
    ADD CONSTRAINT beneficiaries_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: sessions sessions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: transfers transfers_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transfers
    ADD CONSTRAINT transfers_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- PostgreSQL database dump complete
--

\unrestrict LVpmIw6wlviR18G9X7evEavjDktDryo6fbDeloOaKv6TFwD7mQk2jYIMnzhvzch

