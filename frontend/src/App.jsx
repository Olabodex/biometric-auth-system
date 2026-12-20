import { BrowserRouter, Routes, Route } from "react-router-dom";
import { lazy, Suspense, useState, useEffect } from "react";
import Layout from "./components/Layout";
import Home from "./pages/Home";
const Enroll = lazy(() => import("./pages/Enroll"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
import { getActiveSession } from "./utils/wallet";

export default function App() {
  const [walletAddress, setWalletAddress] = useState(null);

  useEffect(() => {
    setWalletAddress(getActiveSession());
  }, []);

  return (
    <BrowserRouter>
      <Layout walletAddress={walletAddress}>
        <Suspense fallback={<p className="fine">Loading demo…</p>}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/enroll" element={<Enroll onEnrolled={setWalletAddress} />} />
          <Route path="/dashboard" element={<Dashboard onLogout={() => setWalletAddress(null)} />} />
        </Routes>
        </Suspense>
      </Layout>
    </BrowserRouter>
  );
}
