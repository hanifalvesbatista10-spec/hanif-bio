import { parseInline } from "../../services/studyText";
import "../../styles/study-text.css";

const inline = (parts) => parts.map((part, index) => {
  if (part.type === "bold") return <strong key={index}>{inline(part.parts)}</strong>;
  if (part.type === "italic") return <em key={index}>{inline(part.parts)}</em>;
  if (part.type === "link") return <a key={index} href={part.href} target="_blank" rel="noopener noreferrer">{inline(part.parts)}</a>;
  return part.text;
});

const Line = ({ text }) => inline(parseInline(text));

const Lines = ({ lines }) => lines.map((text, index) => (
  <span key={index}>{index > 0 && <br />}<Line text={text} /></span>
));

function List({ list }) {
  const Tag = list.ordered ? "ol" : "ul";
  return (
    <Tag start={list.ordered && list.start !== 1 ? list.start : undefined}>
      {list.items.map((item, index) => (
        <li key={index}>
          <Line text={item.text} />
          {item.children && <List list={item.children} />}
        </li>
      ))}
    </Tag>
  );
}

// Mostra os blocos de parseStudyText. idPrefix mantém as âncoras únicas na página.
export default function StudyText({ blocks, idPrefix = "" }) {
  return (
    <div className="st-text">
      {blocks.map((block, index) => {
        if (block.type === "h2") return <h3 key={index} id={`${idPrefix}${block.id}`} tabIndex={-1}><Line text={block.text} /></h3>;
        if (block.type === "h3") return <h4 key={index}><Line text={block.text} /></h4>;
        if (block.type === "hr") return <hr key={index} />;
        if (block.type === "quote") return <blockquote key={index}><Lines lines={block.lines} /></blockquote>;
        if (block.type === "list") return <List key={index} list={block} />;
        if (block.type === "img") {
          return (
            <figure key={index} className="st-figure">
              <img src={block.src} alt={block.alt} loading="lazy" />
              {block.alt && <figcaption aria-hidden="true">{block.alt}</figcaption>}
            </figure>
          );
        }
        if (block.type === "table") {
          return (
            <div key={index} className="st-table">
              <table>
                {block.head.length > 0 && <thead><tr>{block.head.map((cell, at) => <th key={at} scope="col"><Line text={cell} /></th>)}</tr></thead>}
                <tbody>{block.rows.map((row, at) => <tr key={at}>{row.map((cell, column) => <td key={column}><Line text={cell} /></td>)}</tr>)}</tbody>
              </table>
            </div>
          );
        }
        return <p key={index}><Lines lines={block.lines} /></p>;
      })}
    </div>
  );
}
