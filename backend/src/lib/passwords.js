// Política de contraseñas (una sola para altas, cargas masivas y cambio de contraseña)
const bcrypt = require('bcryptjs');
const config = require('../config');

const MIN_PWD = 6;
const SHORT_PWD = `La contraseña debe tener al menos ${MIN_PWD} caracteres`;
const isShortPwd = pwd => String(pwd).length < MIN_PWD;
const hashPwd = pwd => bcrypt.hash(String(pwd), config.bcryptCost);

// Motivo por el que no sirve la contraseña nueva elegida por el usuario, o null si está bien
const newPasswordProblem = (pwd, { dni, current }) => {
  if (typeof pwd !== 'string' || isShortPwd(pwd)) return SHORT_PWD;
  if (pwd === current) return 'La contraseña nueva tiene que ser distinta de la actual';
  if (dni && pwd.trim().toLowerCase() === String(dni).trim().toLowerCase()) {
    return 'La contraseña no puede ser tu legajo / DNI';
  }
  return null;
};

module.exports = { MIN_PWD, SHORT_PWD, isShortPwd, hashPwd, newPasswordProblem };
