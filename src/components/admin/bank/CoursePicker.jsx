// Para quais cursos a questão vale. Nenhum marcado = qualquer aluno com algum curso ativo.
export default function CoursePicker({ products, value, onChange }) {
  const toggle = (id) => onChange(value.includes(id) ? value.filter((item) => item !== id) : [...value, id]);
  return (
    <fieldset className="qb-courses">
      <legend>Para quais cursos</legend>
      <div className="qb-courses-list">
        {products.map((product) => (
          <label className="fa-check" key={product.id}>
            <input type="checkbox" checked={value.includes(product.id)} onChange={() => toggle(product.id)} />
            {product.title}
          </label>
        ))}
      </div>
      <p className="fa-help">{value.length ? "Só alunos com um desses cursos ativo treinam." : "Nenhum marcado: vale para qualquer aluno com algum curso ativo."}</p>
    </fieldset>
  );
}
