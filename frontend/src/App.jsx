import { BrowserRouter, Routes, Route } from "react-router-dom";
import { useState, useEffect } from "react";
import Layout from "./components/Layout";
import Enroll from "./pages/Enroll";
import Dashboard from "./pages/Dashboard";
import { getActiveSession } from "./utils/wallet";

export default function App() {
  const [walletAddress, setWalletAddress] = useState(null);

  useEffect(() => {
    setWalletAddress(getActiveSession());
  }, []);

  return (
    <BrowserRouter>
      <Layout walletAddress={walletAddress}>
        <Routes>
          <Route path="/" element={<Enroll onEnrolled={setWalletAddress} />} />
          <Route path="/dashboard" element={<Dashboard onLogout={() => setWalletAddress(null)} />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}
