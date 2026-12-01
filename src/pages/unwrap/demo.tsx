import { useMemo, useState } from 'react';
import { gameClient } from './api';
import { Game } from './Game';

const students = { 'demo-a': 'Avery', 'demo-b': 'Sam (full board)' };
type Student = keyof typeof students;

export default function UnwrapDemo() {
  const [selected, setStudent] = useState<Student>(() => sessionStorage.getItem('unwrap-demo-student') === 'demo-b' ? 'demo-b' : 'demo-a');
  const request = useMemo(() => gameClient('/api/unwrap-demo', selected), [selected]);
  return <Game key={selected} request={request} demoControls={<label className="unwrap-demo">
    Nov 30 local demo <select value={selected} onChange={(event) => {
      const student = event.target.value as Student;
      sessionStorage.setItem('unwrap-demo-student', student);
      setStudent(student);
    }}>{Object.entries(students).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
  </label>} />;
}
