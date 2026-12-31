/**
 * How many people of imported lists are asked at once (F50, design part 3 §13): so many mails wait at most. 25,000 take about four
 * hours, an update of an incident waits some seconds behind them, and when the provider stops only these have to be asked anew.
 */
export const questionsAtOnce = 100;
