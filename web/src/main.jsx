import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import './styles.css';
import AppLayout from './components/AppLayout';
import Login from './pages/Login';
import Home from './pages/Home';
import Transfer from './pages/Transfer';
import Beneficiaries from './pages/Beneficiaries';
import History from './pages/History';
import Register from './pages/Register';
import Forgot from './pages/Forgot';
import OtpChallenge from './pages/OtpChallenge';
import Password from './pages/Password';
import AdminUsers from './pages/AdminUsers';
import AdminLogs from './pages/AdminLogs';
import AdminTransfers from './pages/AdminTransfers';
import Identity from './pages/Identity';
import Sessions from './pages/Sessions';
import Receive from './pages/Receive';
import Limits from './pages/Limits';
import AdminReconciliation from './pages/AdminReconciliation';
import Cash from './pages/Cash';
import Cards from './pages/Cards';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot" element={<Forgot />} />
        <Route path="/verify" element={<OtpChallenge />} />
        <Route element={<AppLayout />}>
          <Route path="/" element={<Home />} />
          <Route path="/transfer" element={<Transfer />} />
          <Route path="/beneficiaries" element={<Beneficiaries />} />
          <Route path="/history" element={<History />} />
          <Route path="/identity" element={<Identity />} />
          <Route path="/sessions" element={<Sessions />} />
          <Route path="/password" element={<Password />} />
          <Route path="/deposit" element={<Cash mode="deposit" />} />
          <Route path="/withdraw" element={<Cash mode="withdraw" />} />
          <Route path="/receive" element={<Receive />} />
          <Route path="/limits" element={<Limits />} />
          <Route path="/cards" element={<Cards />} />
          <Route path="/admin/reconciliation" element={<AdminReconciliation />} />
          <Route path="/admin/users" element={<AdminUsers />} />
          <Route path="/admin/logs" element={<AdminLogs />} />
          <Route path="/admin/transfers" element={<AdminTransfers />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>,
);
