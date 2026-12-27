--
-- PostgreSQL database dump
--

\restrict LKL6fEjdFvGguJ1hmImjj71jqVvtXKd2dZety0wHc7XNXl3vglPyjJvyEPf32iV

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
-- Name: directory; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.directory (
    phone text NOT NULL,
    full_name text NOT NULL,
    bank_id text NOT NULL,
    account_number text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.messages (
    id text NOT NULL,
    transfer_ref text NOT NULL,
    from_bank text NOT NULL,
    to_bank text NOT NULL,
    from_account text NOT NULL,
    to_account text NOT NULL,
    amount_minor bigint NOT NULL,
    currency text NOT NULL,
    status text NOT NULL,
    failure_code text,
    failure_reason text,
    latency_ms integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone
);


--
-- Name: directory directory_account_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.directory
    ADD CONSTRAINT directory_account_number_key UNIQUE (account_number);


--
-- Name: directory directory_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.directory
    ADD CONSTRAINT directory_pkey PRIMARY KEY (phone);


--
-- Name: messages messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (id);


--
-- Name: messages messages_transfer_ref_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_transfer_ref_key UNIQUE (transfer_ref);


--
-- Name: directory_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX directory_name_idx ON public.directory USING btree (lower(full_name));


--
-- PostgreSQL database dump complete
--

\unrestrict LKL6fEjdFvGguJ1hmImjj71jqVvtXKd2dZety0wHc7XNXl3vglPyjJvyEPf32iV

