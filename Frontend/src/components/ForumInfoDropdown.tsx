import React from 'react';
import AuthInstruction from './AuthInstruction';
import { forumsDropdownData } from '../utils'; 
const ForumInfoDropdown: React.FC = () => {
  const dropdownStyles: React.CSSProperties = {
    whiteSpace: 'normal', maxWidth: '700px', maxHeight: '450px',
    overflowY: 'auto', fontSize: '0.9rem', padding: '15px', width: '500px',
  };
  const generalInstructionStyle: React.CSSProperties = {
    backgroundColor: '#e7f3fe', padding: '10px', borderRadius: '4px',
    marginBottom: '20px', fontSize: '0.85rem', borderLeft: '3px solid #007bff',
  };

  return (
    <div className="dropdown-menu p-3" style={dropdownStyles} onClick={(e) => e.stopPropagation()}>
      <div style={generalInstructionStyle}>
        <p style={{ margin: 0, fontWeight: 'bold' }}></p>
        <p style={{ margin: '5px 0 0 0' }}>

        </p>
      </div>
      {forumsDropdownData.map((forum, index) => (
        <div key={forum.name} style={{ marginBottom: '1rem' }}>
          <h5 style={{ marginBottom: '0.25rem', fontSize: '1rem' }}>
            {forum.url ? (
              <a href={forum.url} target="_blank" rel="noopener noreferrer">{forum.name}</a>
            ) : ( forum.name )}
          </h5>
          {forum.requiresAuthForScript && <AuthInstruction />}
          {forumsDropdownData.length > 1 && index < forumsDropdownData.length - 1 && (
            <hr style={{ marginTop: '1rem', marginBottom: '1rem' }} />
          )}
        </div>
      ))}
    </div>
  );
};
export default ForumInfoDropdown;