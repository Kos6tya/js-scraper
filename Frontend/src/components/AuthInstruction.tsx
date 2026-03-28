import React from 'react';

const AuthInstruction: React.FC = () => {
  const instructionBoxStyle: React.CSSProperties = {
    backgroundColor: '#fff9e6', border: '1px solid #ffecb3', borderRadius: '4px',
    padding: '10px 15px', marginTop: '10px', fontSize: '0.85rem', color: '#594500',
  };
  const instructionListStyle: React.CSSProperties = { margin: '5px 0 0 20px', paddingLeft: 0, };

  return (
    <div style={instructionBoxStyle}>
      <p style={{ margin: 0, fontWeight: 'bold' }}></p>
      <ol style={instructionListStyle}>

      </ol>
    </div>
  );
};
export default AuthInstruction;