/* รันก่อนวาดหน้า: บอกว่ามี JavaScript และคืนค่าที่ผู้ใช้เลือกไว้ (เก็บเฉพาะในเครื่อง) */
(() => {
  const r = document.documentElement; r.classList.add('js');
  try {
    if (localStorage.getItem('art74_night') === '1') r.classList.add('night');
    const s = localStorage.getItem('art74_size'); if (s === '2' || s === '3') r.dataset.size = s;
  } catch { /* เปิดแบบส่วนตัวหรือปิดที่เก็บข้อมูล ใช้ค่าเริ่มต้น */ }
  // กันหน้าว่าง: ถ้าสคริปต์หลักโหลดไม่ขึ้น ให้กลับไปแสดงแบบไม่มีอนิเมชัน
  setTimeout(() => { if (!window.__art74) r.classList.remove('js'); }, 5000);
})();
