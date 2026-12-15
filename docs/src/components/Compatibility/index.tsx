import React from 'react';

import styles from './styles.module.css';

export function Supported({ label }: { label: string }) {
  return <div className={styles.supported}>{label}</div>;
}

export function Yes() {
  return <Supported label="yes" />;
}

export function No() {
  return <div className={styles.notSupported}>no</div>;
}

interface VersionProps {
  version: string;
}

export function Version({ version }: VersionProps) {
  return <div className={styles.version}>{version}</div>;
}

export function Spacer() {
  return <div className={styles.spacer}></div>;
}
