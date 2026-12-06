const TONE = {
  success: "bg-success-bg text-success border-success-line",
  error:   "bg-danger-bg text-danger border-danger-line",
  warning: "bg-warning-bg text-warning border-warning-line",
};

export default function Toast({msg,type="success"}) {
  return (
    <div className={`fixed top-4 right-4 z-[9999] border rounded-lg py-3 px-4.5 text-[13px] max-w-[378px] shadow-[0_4px_12px_rgba(0,0,0,0.12)] font-medium ${TONE[type]||TONE.success}`}>
      {msg}
    </div>
  );
}
